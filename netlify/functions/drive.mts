// Colorado Ravers uploads: connecting the site to the owner's Google Drive (owner only).
// The Google Drive box on coloradoravers.xrobot.media/upload (edit mode) uses these. How the
// connection works and the one-time Google setup: netlify/lib/drive.mts.
//
//   POST /api/drive { action: "status", event? }  → { configured, connected, broken?, account?, quota?, folder? }
//        folder: where uploads for the upload page's show go (made if it's missing).
//   POST /api/drive { action: "connect" }         → { url }  Google's permission page. Sets a short-lived
//        cookie that the callback checks, so only the browser that asked can finish connecting.
//   POST /api/drive { action: "contacts", event? } → { show, people: [{ via, label, to, names, creditAs, files, last }], without, more }
//        who asked for aftermovie updates, read from the files' Drive details (upload.mts writes them).
//        without: how many credit names left no contact. Nothing is stored outside Drive.
//   GET  /api/drive/callback?code&state           ← Google sends the owner back here. Saves the
//        connection, makes the show's folder, then returns to /upload?drive=connected (or drive=error&why=…).
//   POST /api/drive { action: "disconnect" }      → forgets the connection and asks Google to revoke it.
//        Files already in Drive stay there.
// Every POST needs a passkey sign-in on this address (session cookie, see netlify/lib/session.mts).

import type { Config, Context } from "@netlify/functions";
import {
  SCOPE, about, aftermovieFiles, clientId, clientSecret, connection, folderUrl, google, googleConfigured, policyFor, rememberToken,
  saveConnection, showFolder,
} from "../lib/drive.mts";
import { b64u, env, json, publishingConfigured, readCookie, readSession, sign, siteOrigin, unsign } from "../lib/session.mts";

const STATE_COOKIE = "__Host-xr_gstate";
const STATE_MS = 10 * 60_000;
const callbackFor = (origin: string) => origin + "/api/drive/callback";

// Back to the upload page's Google Drive box with the result.
function back(origin: string, result: string, why = "") {
  const q = "drive=" + result + (why ? "&why=" + why : "");
  return new Response(null, {
    status: 303,
    headers: {
      location: `${origin}/upload?${q}#drive-panel`,
      "set-cookie": `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
      "cache-control": "no-store",
    },
  });
}

async function callback(req: Request) {
  const url = new URL(req.url);
  const st = await unsign(url.searchParams.get("state") || "");
  if (!st || st.t !== "gstate" || typeof st.o !== "string") {
    return new Response("This Google sign-in link has expired. Go back to the upload page and tap Connect Google Drive again.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const origin: string = st.o;
  if (new URL(origin).host !== url.host && env("XR_ALLOW_LOCALHOST") !== "1") return back(origin, "error", "state");
  if (!readCookie(req, STATE_COOKIE) || readCookie(req, STATE_COOKIE) !== st.n) return back(origin, "error", "state");
  const err = url.searchParams.get("error");
  if (err) return back(origin, "error", err === "access_denied" ? "denied" : "google");
  const code = url.searchParams.get("code");
  if (!code) return back(origin, "error", "google");

  const r = await fetch(google.token(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: callbackFor(origin), grant_type: "authorization_code" }),
  });
  const tok: any = await r.json().catch(() => ({}));
  if (!r.ok || !tok.access_token) {
    console.error("drive: code exchange failed", r.status, tok.error, tok.error_description);
    return back(origin, "error", "google");
  }
  // Google lets people untick the Drive box on its page; without it the site can't make files.
  if (!String(tok.scope || "").split(/\s+/).includes(SCOPE)) return back(origin, "error", "scope");
  if (!tok.refresh_token) return back(origin, "error", "refresh");

  const a = await about(tok.access_token).catch(() => null);
  const user = (a && a.user) || {};
  await saveConnection({
    refreshToken: tok.refresh_token,
    scope: String(tok.scope),
    connectedAt: new Date().toISOString(),
    account: { id: String(user.permissionId || "unknown"), name: String(user.displayName || ""), email: String(user.emailAddress || "") },
  });
  rememberToken(tok.access_token, tok.expires_in, tok.refresh_token);
  // Make the folder for the show the upload page features now, so it's there to move in Drive.
  try {
    const p = await policyFor("", origin);
    if (p) await showFolder(p.show, true);
  } catch (e) { console.error("drive: couldn't make the show folder yet", e); }
  console.log("drive: connected");
  return back(origin, "connected");
}

async function status(body: any, origin: string) {
  const conn = await connection(true);
  const out: any = {
    ok: true, configured: googleConfigured(), connected: !!conn, broken: conn?.broken || null,
    account: conn ? { name: conn.account?.name || "", email: conn.account?.email || "" } : null,
    connectedAt: conn?.connectedAt || null,
  };
  if (!conn || conn.broken || !googleConfigured()) return json(out);
  try {
    const a = await about();
    const limit = Number(a?.storageQuota?.limit), usage = Number(a?.storageQuota?.usage) || 0;
    out.quota = { limit: Number.isFinite(limit) && limit > 0 ? limit : null, usage, free: Number.isFinite(limit) && limit > 0 ? Math.max(0, limit - usage) : null };
    const p = await policyFor(String(body.event || "").slice(0, 80), origin);
    if (p) {
      const id = await showFolder(p.show, true);
      out.folder = { show: p.show.name, name: `${p.show.name} · Colorado Ravers uploads`, url: folderUrl(id) };
      out.mode = p.mode;
    }
  } catch (e: any) {
    out.error = e?.message || "Google Drive didn't answer.";
    const c = await connection(true);
    if (c?.broken) out.broken = c.broken;
  }
  return json(out);
}

const VIA: Record<string, string> = { Instagram: "instagram", Email: "email", Facebook: "facebook", TikTok: "tiktok", Discord: "discord", Other: "other" };

async function contacts(body: any, origin: string) {
  const p = await policyFor(String(body.event || "").slice(0, 80), origin);
  if (!p) return json({ error: "That show isn't on the list." }, 404);
  const { files, more } = await aftermovieFiles(p.show.id);
  const people = new Map<string, { via: string; label: string; to: string; names: string[]; creditAs: string; files: number; last: string }>();
  const everyone = new Set<string>(), reachable = new Set<string>();
  for (const f of files) {
    const d = String(f.description || "");
    const name = (/^Credit: (.+)$/m.exec(d)?.[1] || "").trim() || "No name";
    everyone.add(name.toLowerCase());
    const m = /^Send aftermovie updates to: (Instagram|Email|Facebook|TikTok|Discord|Other) · (.+)$/m.exec(d);
    if (!m) continue;
    reachable.add(name.toLowerCase());
    const to = m[2].trim(), key = m[1] + " " + to.toLowerCase();
    const one = people.get(key) || { via: VIA[m[1]], label: m[1], to, names: [], creditAs: "", files: 0, last: String(f.createdTime || "") };
    if (!one.names.some((n) => n.toLowerCase() === name.toLowerCase())) one.names.push(name);
    if (!one.creditAs) one.creditAs = (/^Credit as: (.+)$/m.exec(d)?.[1] || "").trim();   // newest file that says so
    one.files++;
    people.set(key, one);
  }
  return json({ ok: true, show: p.show.name, people: [...people.values()], without: [...everyone].filter((n) => !reachable.has(n)).length, more }, 200, { "cache-control": "no-store" });
}

export default async (req: Request, _context: Context) => {
  try {
    if (req.method === "GET") {
      if (new URL(req.url).pathname.endsWith("/callback")) return await callback(req);
      return json({ error: "POST only." }, 405);
    }
    if (req.method !== "POST") return json({ error: "POST only." }, 405);
    if (!publishingConfigured()) return json({ error: "XR_PUBLISH_KEY_HASH isn't set on Netlify yet, so sign-in is off." }, 503);
    const site = siteOrigin(req);
    if (!site) return json({ error: "This only works from the live site's own address." }, 403);
    if (!(await readSession(req))) return json({ error: "Sign in first." }, 401);
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Body must be JSON." }, 400); }

    switch (body.action) {
      case "status":
        return await status(body, site.origin);

      case "contacts":
        return await contacts(body, site.origin);

      case "connect": {
        if (!googleConfigured()) return json({ error: "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Netlify first (see netlify/lib/drive.mts)." }, 503);
        const nonce = b64u(crypto.getRandomValues(new Uint8Array(18)));
        const state = await sign({ t: "gstate", n: nonce, o: site.origin, exp: Date.now() + STATE_MS });
        const url = new URL(google.auth());
        url.search = new URLSearchParams({
          client_id: clientId(), redirect_uri: callbackFor(site.origin), response_type: "code", scope: SCOPE,
          access_type: "offline", prompt: "consent", include_granted_scopes: "false", state,
        }).toString();
        return json({ ok: true, url: url.toString() }, 200, {
          "set-cookie": `${STATE_COOKIE}=${nonce}; Path=/; Max-Age=${STATE_MS / 1000}; HttpOnly; Secure; SameSite=Lax`,
        });
      }

      case "disconnect": {
        const conn = await connection(true);
        if (conn?.refreshToken) {
          await fetch(google.revoke(), {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ token: conn.refreshToken }),
          }).catch(() => null);
        }
        await saveConnection(null);
        console.log("drive: disconnected");
        return json({ ok: true, connected: false });
      }

      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e: any) {
    console.error(e);
    return json({ error: e?.message || "Something went wrong." }, 502);
  }
};

export const config: Config = {
  path: ["/api/drive", "/api/drive/callback"],
  method: ["GET", "POST"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
