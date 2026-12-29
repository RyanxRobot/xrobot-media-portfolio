// Colorado Ravers uploads for visitors: coloradoravers.xrobot.media/api/upload
// (the page is coloradoravers.xrobot.media/upload, printed on the shirt QR). How the Google Drive
// connection works, the folders, and the one-time setup: netlify/lib/drive.mts.
//
//   GET  /api/upload?e=<show id>
//        → { open, reason?, show, mode, stage, now, maxBytes, maxFiles, chunkBytes }
//        What the page may offer right now, by the server's clock. reason: "not-connected" | "paused".
//   POST { action: "start", event, mode, file: { name, size, type }, credit, artist, night,
//          permission, consentVersion, galleryConsent, sequence, batch }
//        → { ok, uploadUrl, name, token, chunkBytes }
//        Checks everything, names the file, and opens a one-file upload link in the show's Drive
//        folder. The browser then sends the bytes straight to Google with uploadUrl.
//   POST { action: "offset", token }     → { ok, offset, done, gone, file? }
//        Where Google is at with that file (the page asks after a dropped connection).
//   POST { action: "finish", token, fileId } → { ok, name }
//        Confirms the finished file really is in the show's folder at the right size.
//
// The rules (server time, America/Denver show times from data/ravers.js):
//   - Until a show's aftermovie window closes (4 weeks after its last night unless set otherwise),
//     it takes photos and videos for the aftermovie, filed by night. Gallery permission is optional.
//   - After that, and for older shows without nights, photos only, for the event gallery, and gallery
//     permission is required. Videos are refused.
//   - A link opened before the cutoff stays good for that one file (Google ends unused links after
//     about a week); the stage it was admitted in is written on the file.
//   - Up to 10 GB a file. Name: <credit>_<night>_<artist>_<001>.<original extension>.

import type { Config, Context } from "@netlify/functions";
import {
  MAX_BYTES, MAX_FILES, Refusal, TZ, chunkBytes, clock, connection, fileInfo, forgetFolders, freeBytes, isUploadUrl,
  openSession, policyFor, sessionStatus, spend, targetFolder,
} from "../lib/drive.mts";
import { json, publishingConfigured, sign, siteOrigin, unsign } from "../lib/session.mts";

// The aftermovie permission wording on the upload page, by version. The page says which one the visitor
// saw (consentVersion) and that one is recorded with each file. A page left open from before versions
// were sent doesn't say, so a missing or unknown version counts as the first wording, never a newer one.
// If the page's wording changes, add a version here and keep the old ones.
// clips: the wording also covers other Colorado Ravers videos, including teasers and ads.
const FIRST_CONSENT = "2026-12-v1";
const CONSENT: Record<string, { aftermovie: string; clips: boolean }> = {
  "2026-12-v1": {
    aftermovie: "These are my photos or videos, and Colorado Ravers may include them in the community aftermovie.",
    clips: false,
  },
  "2026-12-v2": {
    aftermovie: "These are my photos or videos, and Colorado Ravers may use them in the community aftermovie and in other Colorado Ravers videos, including teasers and ads. Finished videos won't be changed or taken down to remove footage.",
    clips: true,
  },
};
const GALLERY_PERMISSION = "These are my photos, and I have permission to share them.";
const GALLERY_CONSENT = "I'd like my photos included in the Colorado Ravers event gallery.";

const PHOTO_EXT = /^(heic|heif|jpg|jpeg|png|webp|gif|avif|tif|tiff|dng)$/;
const VIDEO_EXT = /^(mov|mp4|m4v|webm|mkv|avi|3gp|mts|m2ts|hevc)$/;
const MIME_BY_EXT: Record<string, string> = {
  heic: "image/heic", heif: "image/heif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", avif: "image/avif", tif: "image/tiff", tiff: "image/tiff", dng: "image/x-adobe-dng",
  mov: "video/quicktime", mp4: "video/mp4", m4v: "video/x-m4v", webm: "video/webm", mkv: "video/x-matroska",
  avi: "video/x-msvideo", "3gp": "video/3gpp", mts: "video/mp2t", m2ts: "video/mp2t", hevc: "video/hevc",
};
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif", "image/webp": "webp",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
};

const TOKEN_DAYS = 8;   // Google ends an unused upload link after about a week

// Text from the form: no control characters, trimmed, bounded.
const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// The same as the page's safeSegment: accents dropped, anything else becomes "-", bounded.
function safeSegment(value: unknown, fallback: string, limit = 48) {
  const clean = String(value || "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, limit).replace(/-$/, "");
  return clean || fallback;
}

function extensionOf(name: string, type: string) {
  const m = /\.([a-zA-Z0-9]{1,10})$/.exec(name);
  return m ? m[1].toLowerCase() : EXT_BY_MIME[type] || "bin";
}

// "photo", "video", or "" when it's neither (or the type and the extension disagree).
function kindOf(type: string, ext: string) {
  const byType = type.startsWith("image/") ? "photo" : type.startsWith("video/") ? "video" : "";
  const byExt = PHOTO_EXT.test(ext) ? "photo" : VIDEO_EXT.test(ext) ? "video" : "";
  if (byType && byExt && byType !== byExt) return "";
  if (byType) return byType;
  return !type || type === "application/octet-stream" ? byExt : "";
}

const denverTime = (t: number) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(t) + " (Denver time)";

const refuse = (status: number, code: string, error: string, fatal = false) => json({ error, code, fatal }, status);

async function start(body: any, origin: string) {
  const conn = await connection();
  if (!conn) return refuse(503, "not-connected", "Uploads aren't open yet. Check back soon.", true);
  if (conn.broken) return refuse(503, "paused", "Uploads are paused for a moment. Please try again soon.", true);

  const policy = await policyFor(text(body.event, 80), origin);
  if (!policy) return refuse(404, "no-show", "That show isn't on the list.", true);
  // The page shows different permission wording in each mode; make sure the visitor saw the right one.
  if (body.mode !== policy.mode) {
    return refuse(409, "stage-changed", policy.mode === "gallery"
      ? "Aftermovie submissions just closed. The page has switched to gallery photos: check the boxes again to send photos."
      : "The upload window changed. Check the boxes again and resend.", true);
  }

  const f = body.file || {};
  const original = text(f.name, 240) || "file";
  const size = Number(f.size);
  const type = text(f.type, 100).toLowerCase();
  if (!Number.isInteger(size) || size < 1) return refuse(400, "bad-file", `${original} is empty.`);
  if (size > MAX_BYTES) return refuse(413, "too-big", `${original} is larger than 10 GB.`);
  const ext = extensionOf(original, type);
  const kind = kindOf(type, ext);
  if (!kind) return refuse(415, "bad-type", `${original} doesn't look like a photo or video.`);
  if (policy.mode === "gallery" && kind !== "photo") {
    return refuse(403, "closed", policy.show.closes
      ? "Aftermovie submissions are closed, so videos can't be sent anymore. Photos for the event gallery are still welcome."
      : `${policy.show.name} takes photos for its gallery only.`);
  }

  const credit = text(body.credit, 120);
  if (!credit) return refuse(400, "no-credit", "Enter the name you want credited.");
  const artist = text(body.artist, 120);
  const nightKeys = policy.show.nights.map((n) => n.key);
  const night = nightKeys.length ? text(body.night, 10) : "gallery";
  if (nightKeys.length && !nightKeys.includes(night)) return refuse(400, "no-night", "Choose which night this was captured.");
  if (body.permission !== true) return refuse(400, "no-permission", "Please confirm permission before uploading.");
  const consentVersion = typeof body.consentVersion === "string" && Object.hasOwn(CONSENT, body.consentVersion) ? body.consentVersion : FIRST_CONSENT;
  const consent = CONSENT[consentVersion];
  const galleryConsent = body.galleryConsent === true;
  if (policy.mode === "gallery" && !galleryConsent) return refuse(400, "no-gallery-consent", "Please check gallery permission to send photos.");
  const sequence = Number(body.sequence);
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999) return refuse(400, "bad-file", "That file's place in the batch is missing.");
  const batch = /^[A-Za-z0-9-]{4,40}$/.test(String(body.batch || "")) ? String(body.batch) : "unknown";

  const free = await freeBytes();
  if (free !== null && size > free - 500_000_000) {
    console.warn("drive: not enough space", { size, free });
    return refuse(507, "full", "The Colorado Ravers Drive is full right now, so new files can't be taken. Please try again later.", true);
  }

  const name = `${safeSegment(credit, "RaverName")}_${night}_${safeSegment(artist, "UnknownArtist", 64)}_${String(sequence).padStart(3, "0")}.${ext}`;
  const mimeType = type.startsWith("image/") || type.startsWith("video/") ? type : MIME_BY_EXT[ext] || "application/octet-stream";
  const folderKind = policy.mode === "gallery" ? "gallery" : night;
  const nightLabel = policy.show.nights.find((n) => n.key === night)?.label || "";
  const now = Date.now();
  const description = [
    `Colorado Ravers upload · ${policy.show.name}`,
    `Credit: ${credit}`,
    `Artist: ${artist || "not given"}`,
    nightLabel ? `Night: ${nightLabel}` : "",
    `Original file: ${original}`,
    `For: ${policy.mode === "gallery" ? "the event gallery (photos only, not the aftermovie)" : "the community aftermovie"}`,
    `Permission: "${policy.mode === "gallery" ? GALLERY_PERMISSION : consent.aftermovie}"`,
    `Gallery permission: ${galleryConsent ? `yes, "${GALLERY_CONSENT}"` : "no"}${kind === "video" ? " (applies to photos only)" : ""}`,
    `Wording version: ${consentVersion}`,
    `Stage when sent: ${policy.stageLabel}`,
    `Received: ${denverTime(now)}`,
    `Batch ${batch} · file ${String(sequence).padStart(3, "0")}`,
  ].filter(Boolean).join("\n");
  const appProperties: Record<string, string> = {
    xrShow: policy.show.id.slice(0, 60), xrPurpose: policy.mode === "gallery" ? "gallery-only" : "aftermovie",
    xrAftermovie: policy.mode === "gallery" ? "no" : "yes", xrGallery: galleryConsent && kind === "photo" ? "yes" : "no",
    xrStage: policy.stage, xrNight: night, xrConsent: consentVersion,
    xrClips: policy.mode === "aftermovie" && consent.clips ? "yes" : "no", xrBatch: batch, xrSeq: String(sequence),
  };

  let parent = await targetFolder(policy.show, folderKind);
  let uploadUrl: string;
  try {
    uploadUrl = await openSession({ name, mimeType, size, parent, description, appProperties, origin });
  } catch (e) {
    // The folder was deleted in Drive since: make it again, once.
    if (!(e instanceof Refusal) || e.code !== "folder-gone") throw e;
    forgetFolders();
    parent = await targetFolder(policy.show, folderKind, true);
    uploadUrl = await openSession({ name, mimeType, size, parent, description, appProperties, origin });
  }
  spend(size);
  const token = await sign({ t: "upl", u: uploadUrl, f: parent, s: size, n: name, exp: now + TOKEN_DAYS * 86_400_000 });
  console.log("upload: started", { show: policy.show.id, mode: policy.mode, stage: policy.stage, kind, size, name });
  return json({ ok: true, uploadUrl, name, token, chunkBytes: chunkBytes() });
}

async function uploadToken(body: any) {
  const t = await unsign(String(body.token || ""));
  if (!t || t.t !== "upl" || !isUploadUrl(t.u)) return null;
  return t as { u: string; f: string; s: number; n: string };
}

async function offset(body: any) {
  const t = await uploadToken(body);
  if (!t) return refuse(400, "bad-token", "This upload link has expired. Start the file again.");
  const st = await sessionStatus(t.u, t.s);
  return json({ ok: true, offset: st.offset, done: st.done, gone: st.gone, file: st.done && st.file ? { id: st.file.id, name: st.file.name } : null });
}

async function finish(body: any) {
  const t = await uploadToken(body);
  if (!t) return refuse(400, "bad-token", "This upload link has expired. Start the file again.");
  const id = String(body.fileId || "");
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) return refuse(400, "bad-file", "Google Drive didn't return the file.");
  const f = await fileInfo(id);
  if (!f || f.trashed) return refuse(404, "missing", "Google Drive doesn't have this file. Try sending it again.");
  if (!(f.parents || []).includes(t.f) || Number(f.size) !== t.s) {
    console.error("upload: finished file doesn't match", { id, size: f.size, expected: t.s });
    return refuse(409, "mismatch", "The file in Google Drive doesn't match what was sent. Try sending it again.");
  }
  console.log("upload: finished", { name: f.name, size: t.s });
  return json({ ok: true, name: f.name });
}

async function status(url: URL) {
  const conn = await connection();
  const policy = await policyFor(text(url.searchParams.get("e"), 80), url.origin).catch((e) => { console.error(e); return null; });
  const show = policy ? { id: policy.show.id, name: policy.show.name } : null;
  const reason = !conn ? "not-connected" : conn.broken ? "paused" : !policy ? "no-show" : "";
  return json({
    ok: true, open: !reason, ...(reason ? { reason } : {}), show,
    mode: policy ? policy.mode : null, stage: policy ? policy.stage : null,
    now: clock.now(), maxBytes: MAX_BYTES, maxFiles: MAX_FILES, chunkBytes: chunkBytes(),
  });
}

export default async (req: Request, _context: Context) => {
  try {
    if (req.method === "GET") return await status(new URL(req.url));
    if (req.method !== "POST") return json({ error: "GET or POST only." }, 405);
    if (!publishingConfigured()) return refuse(503, "not-connected", "Uploads aren't open yet. Check back soon.", true);
    const site = siteOrigin(req);
    if (!site) return json({ error: "Uploads only work from the Colorado Ravers site itself." }, 403);
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Body must be JSON." }, 400); }
    if (body.action === "start") return await start(body, site.origin);
    if (body.action === "offset") return await offset(body);
    if (body.action === "finish") return await finish(body);
    return json({ error: "Unknown action." }, 400);
  } catch (e: any) {
    if (e instanceof Refusal) return refuse(e.status, e.code, e.message, e.code === "not-connected" || e.code === "paused");
    console.error(e);
    return json({ error: "Something went wrong on the upload server. Please try again.", code: "server" }, 502);
  }
};

export const config: Config = {
  path: "/api/upload",
  method: ["GET", "POST"],
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};

