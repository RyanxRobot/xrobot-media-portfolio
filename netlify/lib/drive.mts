// Colorado Ravers uploads: the site's own connection to the owner's Google Drive, and the show rules
// the upload server enforces. Used by netlify/functions/drive.mts (owner: connect, status, disconnect)
// and netlify/functions/upload.mts (visitors: start an upload, check on it, confirm it).
//
// How it works
//   The owner signs in on the site (passkey), opens coloradoravers.xrobot.media/upload in edit mode and
//   taps "Connect Google Drive" in the Google Drive box. Google asks once for permission with the
//   drive.file scope: the site can only see and change files and folders it made itself, never anything
//   else in the Drive. Google returns a refresh token, which is kept in Netlify Blobs (store "xr-drive"),
//   never in the repo or a page.
//   Visitors never sign in to Google. For each file the server opens a one-file upload link (a Google
//   "resumable upload session") inside the show's folder, with the file's name, size and type fixed by
//   the server. The visitor's browser sends the bytes straight to Google with that link, so the files
//   never pass through Netlify or Cloudflare.
//
// Folders (made by the site, so drive.file can write into them). Move them anywhere in your Drive
// (for example into an older uploads folder); uploads keep landing in them:
//   "<show> · Colorado Ravers uploads"          one per show
//     "Night 1 · Dec 30", "Night 2 · Dec 31"   aftermovie footage, by the night chosen on the form
//     "Gallery photos"                         photos sent once the aftermovie window has closed, and
//                                              photos for older shows (they never join the aftermovie pool)
//   "Other events · Colorado Ravers uploads"   the upload page's "Another event" tab
//     "2025-08-16 · <event name>"               one per event, named and dated by whoever sent the files
//   Each file's Drive description records the credit name, artist, night, original file name, both
//   permission answers with their wording, the stage it arrived in, and when.
//
// One-time setup (Google Cloud console, signed in as the Drive's owner):
//   1. Create a project, enable the "Google Drive API".
//   2. Google Auth Platform → Branding / Audience: app name "Colorado Ravers uploads", user type External.
//      Then PUBLISH the app ("In production"). drive.file is a non-sensitive scope, so no review is
//      needed. Left in "Testing", Google ends the connection after 7 days.
//   3. Clients → Create client → Web application. Authorized redirect URI:
//        https://coloradoravers.xrobot.media/api/drive/callback
//   4. Netlify → Project configuration → Environment variables (scope: Functions):
//        GOOGLE_CLIENT_ID       the client ID
//        GOOGLE_CLIENT_SECRET   the client secret (tick "Contains secret values")
//      XR_PUBLISH_KEY_HASH must already be set: it signs the sign-in cookies and the upload tokens.
//   5. Deploy, sign in on coloradoravers.xrobot.media, open /upload, turn on edit mode, Connect Google Drive.

import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { env } from "./session.mts";

export const SCOPE = "https://www.googleapis.com/auth/drive.file";
export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const MAX_BYTES = 10_000_000_000;   // 10 GB a file, as the form says
export const MAX_FILES = 10;               // per batch, as the form says
export const TZ = "America/Denver";

// Local tests (XR_ALLOW_LOCALHOST=1 only) can point Google's addresses at a stand-in server.
const testing = () => env("XR_ALLOW_LOCALHOST") === "1";
const testGoogle = () => (testing() ? env("XR_TEST_GOOGLE").replace(/\/+$/, "") : "");
export const google = {
  auth: () => (testGoogle() ? testGoogle() + "/o/oauth2/v2/auth" : "https://accounts.google.com/o/oauth2/v2/auth"),
  token: () => (testGoogle() ? testGoogle() + "/token" : "https://oauth2.googleapis.com/token"),
  revoke: () => (testGoogle() ? testGoogle() + "/revoke" : "https://oauth2.googleapis.com/revoke"),
  api: () => testGoogle() || "https://www.googleapis.com",
};
// The browser sends each file in pieces of this size (Google wants multiples of 256 KiB).
export function chunkBytes() {
  const kib = testing() ? parseInt(env("XR_TEST_CHUNK_KIB"), 10) : 0;
  return (kib > 0 ? Math.ceil(kib / 256) * 256 : 8 * 1024) * 1024;
}

export const clientId = () => env("GOOGLE_CLIENT_ID").trim();
export const clientSecret = () => env("GOOGLE_CLIENT_SECRET").trim();
export const googleConfigured = () => !!(clientId() && clientSecret());

// Tests swap these (an in-memory store, a fixed clock).
export const clock = { now: () => Date.now() };
const blobs = () => getStore({ name: "xr-drive", consistency: "strong" });
export const driveStore = {
  async get(key: string): Promise<any> { return blobs().get(key, { type: "json" }); },
  // onlyIfNew: write only if the key doesn't exist yet. Returns whether it was written.
  async set(key: string, value: unknown, onlyIfNew = false): Promise<boolean> {
    const r: any = await blobs().setJSON(key, value, onlyIfNew ? { onlyIfNew: true } : {});
    return !r || r.modified !== false;
  },
  async del(key: string): Promise<void> { await blobs().delete(key); },
};

// A refusal with a status code and a short code the upload page understands.
export class Refusal extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------- the connection ----------
export type Connection = {
  refreshToken: string;
  scope: string;
  connectedAt: string;
  account: { id: string; name: string; email: string };
  broken?: string;
};
let connMemo: { at: number; value: Connection | null } | null = null;
let tokenMemo: { token: string; exp: number; rt: string } | null = null;

export async function connection(fresh = false): Promise<Connection | null> {
  if (!fresh && connMemo && Date.now() - connMemo.at < 30_000) return connMemo.value;
  const value = ((await driveStore.get("google")) as Connection | null) || null;
  connMemo = { at: Date.now(), value };
  return value;
}

export async function saveConnection(c: Connection | null) {
  if (c) await driveStore.set("google", c);
  else await driveStore.del("google");
  connMemo = { at: Date.now(), value: c };
  if (!c || c.broken) tokenMemo = null;
}

export function rememberToken(token: string, expiresIn: unknown, refreshToken: string) {
  tokenMemo = { token, exp: Date.now() + (Number(expiresIn) || 3600) * 1000, rt: refreshToken };
}

export async function accessToken(): Promise<string> {
  const conn = await connection();
  if (!conn || !conn.refreshToken) throw new Refusal(503, "not-connected", "Uploads aren't connected to Google Drive yet.");
  if (conn.broken) throw new Refusal(503, "paused", "Uploads are paused for a moment. Please try again soon.");
  if (tokenMemo && tokenMemo.rt === conn.refreshToken && tokenMemo.exp - Date.now() > 120_000) return tokenMemo.token;
  const r = await fetch(google.token(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), refresh_token: conn.refreshToken, grant_type: "refresh_token" }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    if (j.error === "invalid_grant") {
      // Revoked, or the Google app was left in Testing (those connections end after 7 days).
      await saveConnection({ ...conn, broken: "Google ended the connection (it was removed, or the Google app is still in Testing). Connect Google Drive again." });
      throw new Refusal(503, "paused", "Uploads are paused for a moment. Please try again soon.");
    }
    console.error("drive: token refresh failed", r.status, j.error);
    throw new Refusal(502, "google", "Google Drive didn't answer. Please try again in a minute.");
  }
  rememberToken(j.access_token, j.expires_in, conn.refreshToken);
  return j.access_token;
}

// A Google API call with the owner's access token (or the one given).
export async function gapi(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const headers = (t: string): Record<string, string> => ({
    authorization: `Bearer ${t}`,
    ...(init.body ? { "content-type": "application/json; charset=UTF-8" } : {}),
    ...((init.headers as Record<string, string>) || {}),
  });
  const r = await fetch(google.api() + path, { ...init, headers: headers(token || (await accessToken())) });
  if (r.status === 401 && !token) {
    tokenMemo = null;
    return fetch(google.api() + path, { ...init, headers: headers(await accessToken()) });
  }
  return r;
}

async function gjson(path: string, init: RequestInit = {}, token?: string): Promise<any> {
  const r = await gapi(path, init, token);
  const text = await r.text();
  let j: any = null;
  try { j = text ? JSON.parse(text) : null; } catch { j = null; }
  if (!r.ok) {
    const why = (j && j.error && (j.error.message || j.error)) || r.status;
    throw new Refusal(r.status === 404 ? 404 : 502, "google", `Google Drive: ${why}`.slice(0, 300));
  }
  return j;
}

export async function about(token?: string) {
  return gjson("/drive/v3/about?fields=user(displayName,emailAddress,permissionId),storageQuota(limit,usage)", {}, token);
}

// Free space in the Drive (null when the plan has no limit). Checked every few minutes.
let quotaMemo: { at: number; free: number | null } | null = null;
export async function freeBytes(): Promise<number | null> {
  if (quotaMemo && Date.now() - quotaMemo.at < 5 * 60_000) return quotaMemo.free;
  const a = await about();
  const limit = Number(a?.storageQuota?.limit), usage = Number(a?.storageQuota?.usage) || 0;
  quotaMemo = { at: Date.now(), free: Number.isFinite(limit) && limit > 0 ? Math.max(0, limit - usage) : null };
  return quotaMemo.free;
}
export function spend(bytes: number) { if (quotaMemo && quotaMemo.free !== null) quotaMemo.free = Math.max(0, quotaMemo.free - bytes); }

// ---------- the shows (data/ravers.js, read with the same helpers the pages use) ----------
// netlify.toml includes data/ravers.js and xr-ravers.js with the functions; if they can't be read from
// the bundle, they're fetched from the site itself.
let helpersMemo: { R: any; at: number; web: boolean } | null = null;

async function siteFile(rel: string, origin: string): Promise<{ text: string; web: boolean }> {
  const places = [join(process.cwd(), rel)];
  try { places.push(fileURLToPath(new URL("../../" + rel, import.meta.url))); } catch { /* not a file URL */ }
  for (const p of places) {
    try { return { text: await readFile(p, "utf8"), web: false }; } catch { /* try the next place */ }
  }
  if (origin) {
    const r = await fetch(new URL("/" + rel, origin), { headers: { "cache-control": "no-cache" } });
    if (r.ok) return { text: await r.text(), web: true };
  }
  throw new Error(`Couldn't read ${rel}.`);
}

export async function ravers(origin: string): Promise<any> {
  if (helpersMemo && (!helpersMemo.web || Date.now() - helpersMemo.at < 60_000)) return helpersMemo.R;
  const [data, code] = await Promise.all([siteFile("data/ravers.js", origin), siteFile("xr-ravers.js", origin)]);
  const sandbox: any = { window: {}, location: { pathname: "/", search: "" } };
  vm.runInNewContext(`${data.text}\n;\n${code.text}`, sandbox, { timeout: 2000, filename: "xr-ravers.js" });
  const R = sandbox.window.XR_RAVERS;
  if (!R || typeof R.find !== "function" || typeof R.stageAt !== "function") throw new Error("The show list didn't load.");
  helpersMemo = { R, at: Date.now(), web: data.web || code.web };
  return R;
}

export type Show = { id: string; name: string; nights: { key: string; label: string }[]; closes: number | null };
export type Policy = { show: Show; mode: "aftermovie" | "gallery" | "other"; stage: string; stageLabel: string };

const monthDay = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(t);

// What a show takes right now: aftermovie footage (photos and videos) until its aftermovie window
// closes, then gallery photos only. Older shows without nights take gallery photos only.
// No id: the show the upload page features (xr-ravers.js uploadProject).
export async function policyFor(id: string, origin: string, now = clock.now()): Promise<Policy | null> {
  const R = await ravers(origin);
  const e = id ? R.find(String(id).slice(0, 80)) : R.uploadProject(now);
  if (!e) return null;
  const s = e.sched;
  const nights = s
    ? s.nights.map((n: any, k: number) => ({ key: "day" + (k + 1), label: (s.nights.length > 1 ? "Night " + (k + 1) : "The show") + " · " + monthDay(n.start) }))
    : [];
  const stage = s ? R.stageAt(now, s) : null;
  const gallery = !s || now >= s.aftermovieCloses;
  return {
    show: { id: String(e.id), name: String(e.name || e.id), nights, closes: s ? s.aftermovieCloses : null },
    mode: gallery ? "gallery" : "aftermovie",
    stage: stage ? String(stage.id) : "gallery-only",
    stageLabel: stage ? String(stage.label) : "Gallery photos",
  };
}

// ---------- folders ----------
// Saved in Blobs as folder/<show> and folder/<show>/<day1|day2|…|gallery>, with the Google account
// they belong to. A folder that's gone (trashed, or another account connected) is made again.
const folderMemo = new Map<string, { id: string; account: string; parent: string | null }>();

async function createFolder(name: string, parent: string | null): Promise<string> {
  const j = await gjson("/drive/v3/files?fields=id", {
    method: "POST",
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  if (!j || !j.id) throw new Refusal(502, "google", "Google Drive didn't make the folder.");
  return j.id;
}

async function folderAlive(id: string): Promise<boolean> {
  const r = await gapi(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`);
  if (!r.ok) return false;
  const j: any = await r.json().catch(() => null);
  return !!(j && j.id && !j.trashed);
}

async function ensureFolder(key: string, name: string, parent: string | null, account: string, verify: boolean): Promise<string> {
  const fits = (r: any) => !!(r && r.id && r.account === account && (r.parent || null) === parent);
  const memo = folderMemo.get(key);
  if (!verify && fits(memo)) return memo!.id;
  const saved = await driveStore.get("folder/" + key);
  if (fits(saved) && (!verify || (await folderAlive(saved.id)))) {
    folderMemo.set(key, saved);
    return saved.id;
  }
  const id = await createFolder(name, parent);
  const rec = { id, account, parent, name, created: new Date().toISOString() };
  if (saved) {
    await driveStore.set("folder/" + key, rec);   // replaces one that's gone
  } else if (!(await driveStore.set("folder/" + key, rec, true))) {
    // Another upload made it at the same moment: use that one and remove ours (it's empty).
    const theirs = await driveStore.get("folder/" + key);
    if (fits(theirs)) {
      await gapi(`/drive/v3/files/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
      folderMemo.set(key, theirs);
      return theirs.id;
    }
    await driveStore.set("folder/" + key, rec);
  }
  folderMemo.set(key, rec);
  return id;
}

async function accountId(): Promise<string> {
  const c = await connection();
  if (!c) throw new Refusal(503, "not-connected", "Uploads aren't connected to Google Drive yet.");
  return c.account?.id || "unknown";
}

export async function showFolder(show: Show, verify = false): Promise<string> {
  return ensureFolder(show.id, `${show.name} · Colorado Ravers uploads`, null, await accountId(), verify);
}

// kind: a night key (day1, day2, …) or "gallery".
export async function targetFolder(show: Show, kind: string, verify = false): Promise<string> {
  const root = await showFolder(show, verify);
  const night = show.nights.find((n) => n.key === kind);
  const name = kind === "gallery" ? "Gallery photos" : night ? night.label : kind;
  return ensureFolder(`${show.id}/${kind}`, name, root, await accountId(), verify);
}

// The folder for an event the sender named and dated themselves. The same date and name (ignoring
// capitals and punctuation) always share one folder. "_other" can't clash with a show's id.
export async function otherEventFolder(event: { name: string; date: string; slug: string }, verify = false): Promise<string> {
  const account = await accountId();
  const root = await ensureFolder("_other", "Other events · Colorado Ravers uploads", null, account, verify);
  return ensureFolder(`_other/${event.date}-${event.slug.toLowerCase()}`, `${event.date} · ${event.name}`, root, account, verify);
}

// The aftermovie files sent for a show that are still in the Drive (deleted ones drop out), newest first.
export async function aftermovieFiles(showId: string): Promise<{ files: any[]; more: boolean }> {
  const quote = (s: string) => "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  const q = `trashed = false and appProperties has { key='xrShow' and value=${quote(showId.slice(0, 60))} } and appProperties has { key='xrAftermovie' and value='yes' }`;
  const files: any[] = [];
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const j = await gjson("/drive/v3/files?" + new URLSearchParams({
      q, pageSize: "1000", orderBy: "createdTime desc", fields: "nextPageToken,files(createdTime,description,appProperties)", ...(pageToken ? { pageToken } : {}),
    }));
    files.push(...(j?.files || []));
    pageToken = String(j?.nextPageToken || "");
    if (!pageToken) break;
  }
  return { files, more: !!pageToken };
}

export function forgetFolders() { folderMemo.clear(); }

export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

// ---------- upload sessions ----------
// Opens a one-file upload link in Drive. Google only lets the page at `origin` use it from a browser.
export async function openSession(o: {
  name: string; mimeType: string; size: number; parent: string; description: string;
  appProperties: Record<string, string>; origin: string;
}): Promise<string> {
  const r = await gapi("/upload/drive/v3/files?uploadType=resumable&fields=id,name,size", {
    method: "POST",
    body: JSON.stringify({ name: o.name, mimeType: o.mimeType, parents: [o.parent], description: o.description, appProperties: o.appProperties }),
    headers: { "x-upload-content-type": o.mimeType, "x-upload-content-length": String(o.size), origin: o.origin },
  });
  const location = r.headers.get("location");
  if (!r.ok || !location) {
    const text = await r.text().catch(() => "");
    console.error("drive: couldn't open an upload session", r.status, text.slice(0, 300));
    throw new Refusal(r.status === 404 ? 404 : 502, r.status === 404 ? "folder-gone" : "google", "Google Drive didn't open the upload. Please try again.");
  }
  return location;
}

export const isUploadUrl = (u: string) =>
  typeof u === "string" && u.length < 2048 && u.startsWith(google.api() + "/upload/drive/v3/files?") && /[?&]upload_id=/.test(u);

// Where Google is at with an upload: how many bytes it has, or the finished file.
export async function sessionStatus(url: string, size: number): Promise<{ offset: number; done: boolean; gone: boolean; file: any }> {
  const r = await fetch(url, { method: "PUT", headers: { "content-range": `bytes */${size}` }, body: "" });
  if (r.status === 200 || r.status === 201) {
    const file = await r.json().catch(() => null);
    return { offset: size, done: true, gone: false, file };
  }
  if (r.status === 308) {
    const m = /bytes=\d+-(\d+)/.exec(r.headers.get("range") || "");
    return { offset: m ? Number(m[1]) + 1 : 0, done: false, gone: false, file: null };
  }
  if (r.status === 404 || r.status === 410) return { offset: 0, done: false, gone: true, file: null };
  throw new Refusal(502, "google", `Google Drive didn't say where the upload is at (${r.status}).`);
}

export async function fileInfo(id: string): Promise<any | null> {
  const r = await gapi(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,size,parents,trashed`);
  if (!r.ok) return null;
  return r.json().catch(() => null);
}
