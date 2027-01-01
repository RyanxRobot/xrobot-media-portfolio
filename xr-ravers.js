/* Colorado Ravers (coloradoravers.xrobot.media): shared helpers for the Ravers pages.
   Loaded in each Ravers page's <head>, after data/ravers.js (and data/photography.js where used).

   data/ravers.js holds the shows ("events", newest first) and the older aftermovies. Edit the shows in
   edit mode on the Ravers home page (✎ EDIT CONTENT), or by hand. Per show:
     id          event page address: coloradoravers.xrobot.media/events/<id>
     name        e.g. "Decadence 26-27"
     nights      [{ start, end }], Denver time with the offset written in ("2026-12-30T18:00:00-07:00").
                 A show with nights gets the home page countdown, the stages and the footage windows.
     date        the dates as shown (optional; made from the nights when empty)
     place, blurb, about
     note        where the aftermovie is at, shown with the show's status (home, event and upload pages)
     pageOpen    true once the show's event page is open (edit mode switch). While it's closed, links go
                 to the countdown before the show; after it, the event page says it's coming soon.
     uploadMain  true on the one show picked as the upload page's main event (edit mode switch). It counts
                 until that show's aftermovie uploads close; then the page picks for itself again.
     footageMet  true once the minimum amount of footage for the aftermovie is in (edit mode switch): the
                 upload page's note changes from "we need a minimum" to "the project is a go"
     aftermovie  YouTube video id, once the aftermovie is out ("Watch the aftermovie now")
     photos, cover, credit, photographyEvent   the gallery (see below)
   Footage windows count from the last night's end: editing begins after 1 week, the late window opens
   after 2 weeks, aftermovie uploads close after 4 weeks (gallery photos are still taken after that).
   Override with editingStarts / lateWindowStarts / aftermovieCloses on the show.
   The upload server (netlify/functions/upload.mts) reads these same dates, with this file, to decide
   what it accepts: photos and videos until aftermovie uploads close, then gallery photos only.
   A photo that is also on the Photography page (same file) takes its title, caption and date from
   data/photography.js, and a show's date/place/write-up fall back to that page's event info.

   Which show the pages feature:
     home "Next show"   the soonest show that isn't over yet; with none coming up, the latest show
                        (its footage stage, or "Watch the aftermovie now" once it has one)
     countdown bar      (every Ravers page, under the banner) a show within the next 90 days counts
                        down, its name and dates taking turns beside the clock; with none that close,
                        a "share your footage" prompt while uploads are open; after that, no bar
     upload page        the show picked as the main event (uploadMain) until its aftermovie uploads close;
                        otherwise the show whose footage window is open, else the home page's show. The
                        page's "Another event" tab takes photos and videos from any other event, which
                        the sender names and dates (they never join a show's aftermovie footage)
     Share your footage the nav button, from 90 days before a show until its aftermovie uploads close

   Addresses on the Ravers site (see netlify.toml):
     /                      home        (xRobot Ravers.dc.html)
     /events/<event id>     a show's event page: aftermovie (or its progress), gallery, add photos
                            (xRobot Ravers Event.dc.html; old /galleries/<id> addresses redirect here)
     /upload                share your footage (xRobot Ravers Upload.html); /upload?e=<event id> sends
                            photos to that show's gallery (past shows always take gallery photos) */
(function () {
  'use strict';
  var DAY = 86400000, WEEK = 7 * DAY, TZ = 'America/Denver';

  function ravers() { return (window.XR_DATA && window.XR_DATA.ravers) || {}; }
  function liveMusic() {
    try { return window.XR_DATA.photography.cats.filter(function (c) { return c.key === 'concerts'; })[0] || null; }
    catch (e) { return null; }
  }
  // Camera file names (IMG_1234, a UUID...) aren't captions.
  var RAW = /^(IMG|DSC|DSCF|MVI|GOPR|A\d{5,})[\s_-]*\d*$|^[0-9A-F]{8}( [0-9A-F]{4}){3} [0-9A-F]{12}$/i;
  function clean(s) { s = String(s || '').trim(); return RAW.test(s) ? '' : s; }
  function ytId(u) {
    var s = String(u || '').trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    var m = s.match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/);
    return m ? m[1] : '';
  }

  // ---------- schedules ----------
  // A show's nights and footage windows as timestamps, or null if it has no (valid) nights.
  function scheduleOf(e) {
    var nights = ((e && e.nights) || []).map(function (n) { return { start: Date.parse(n && n.start), end: Date.parse(n && n.end) }; })
      .filter(function (n) { return isFinite(n.start) && isFinite(n.end) && n.end > n.start; })
      .sort(function (a, b) { return a.start - b.start; });
    if (!nights.length) return null;
    var last = nights[nights.length - 1].end;
    function at(key, fallback) { var t = Date.parse(e[key]); return isFinite(t) ? t : fallback; }
    return Object.freeze({
      event: e.name || '', timeZone: TZ, nights: nights,
      firstStart: nights[0].start, lastEnd: last,
      editingStarts: at('editingStarts', last + WEEK),
      lateWindowStarts: at('lateWindowStarts', last + 2 * WEEK),
      aftermovieCloses: at('aftermovieCloses', last + 4 * WEEK)
    });
  }
  function dayParts(t) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric' }).formatToParts(new Date(t))
      .forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  // "Dec 30 – 31, 2026" from the nights' start dates.
  function datesLabel(s) {
    var a = dayParts(s.nights[0].start), b = dayParts(s.nights[s.nights.length - 1].start);
    if (a.year === b.year && a.month === b.month && a.day === b.day) return a.month + ' ' + a.day + ', ' + a.year;
    if (a.year !== b.year) return a.month + ' ' + a.day + ', ' + a.year + ' – ' + b.month + ' ' + b.day + ', ' + b.year;
    if (a.month !== b.month) return a.month + ' ' + a.day + ' – ' + b.month + ' ' + b.day + ', ' + a.year;
    return a.month + ' ' + a.day + ' – ' + b.day + ', ' + a.year;
  }

  // ---------- shows ----------
  function events() {
    var lm = liveMusic();
    var byPath = {};
    ((lm && lm.photos) || []).forEach(function (p) { if (p && p.src) byPath[p.src] = p; });
    var info = (lm && lm.eventInfo) || {};
    var now = Date.now();
    return (ravers().events || []).map(function (e, index) {
      if (!e || !e.id) return null;
      var inf = info[e.photographyEvent || e.name] || {};
      var photos = (e.photos || []).map(function (p) {
        if (typeof p === 'string') p = { src: p };
        if (!p || !p.src) return null;
        var ph = byPath[p.src] || {};
        return {
          src: p.src,
          title: clean(p.title || ph.title),
          description: clean(p.description || ph.description),
          date: p.date || ph.date || '',
          credit: p.credit || e.credit || ''
        };
      }).filter(Boolean);
      var sched = scheduleOf(e);
      return {
        index: index,
        id: String(e.id),
        name: e.name || '',
        date: e.date || (sched ? datesLabel(sched) : '') || inf.date || '',
        place: e.place || inf.place || '',
        blurb: e.blurb || '',
        about: (e.about && e.about.length ? e.about : inf.about) || [],
        note: e.note || '',
        aftermovie: ytId(e.aftermovie),
        sched: sched,
        upcoming: !!(sched && now < sched.lastEnd),
        pageOpen: !!e.pageOpen,
        uploadMain: !!e.uploadMain,
        footageMet: !!e.footageMet,
        cover: e.cover || (photos[0] && photos[0].src) || '',
        photos: photos,
        href: '/events/' + encodeURIComponent(String(e.id))
      };
    }).filter(Boolean);
  }

  function find(id) {
    var all = events();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  // The home page's show: { kind: 'next' | 'latest', event }, or null with no scheduled shows.
  function featured(now) {
    var withSched = events().filter(function (e) { return e.sched; });
    var next = withSched.filter(function (e) { return now < e.sched.lastEnd; })
      .sort(function (a, b) { return a.sched.firstStart - b.sched.firstStart; })[0];
    if (next) return { kind: 'next', event: next };
    var latest = withSched.filter(function (e) { return e.sched.firstStart <= now; })
      .sort(function (a, b) { return b.sched.lastEnd - a.sched.lastEnd; })[0];
    return latest ? { kind: 'latest', event: latest } : null;
  }

  // The show picked as the upload page's main event, while its aftermovie uploads can still come in.
  function pickedUpload(now) {
    return events().filter(function (e) { return e.uploadMain && e.sched && now < e.sched.aftermovieCloses; })[0] || null;
  }
  // The upload page's show: the picked one, else the newest one whose footage window is open, else the
  // home page's show.
  function uploadProject(now) {
    var picked = pickedUpload(now);
    if (picked) return picked;
    var open = events().filter(function (e) { return e.sched && e.sched.firstStart <= now && now < e.sched.aftermovieCloses; })
      .sort(function (a, b) { return b.sched.firstStart - a.sched.firstStart; })[0];
    if (open) return open;
    var f = featured(now);
    return f ? f.event : null;
  }

  // A link to a show: its event page once open. Until then, the home page countdown while the show is
  // the one counting down there (or on now); otherwise the event page, which shows its own countdown
  // before the show and "coming soon" after it. homeHash: '#next-show' on the home page.
  function eventLink(e, now, homeHash) {
    if (e.pageOpen) return e.href;
    var f = featured(now);
    if (e.sched && now < e.sched.lastEnd && f && f.event.id === e.id) return homeHash || '/#next-show';
    return e.href;
  }
  // Footage for the aftermovie is being taken: from the first night until the cutoff.
  function footageOpen(e, now) { return !!(e && e.sched && e.sched.firstStart <= now && now < e.sched.aftermovieCloses); }
  // The "Note from the founder" box at the top of the home and upload pages: temporary, gone once
  // January 31, 2027 is over in Denver. (Its words are in each page.)
  var NOTE_ENDS = Date.parse('2027-02-01T00:00:00-07:00');
  function founderNoteOn(now) { return now < NOTE_ENDS; }
  // The nav's "Share your footage" button: from 90 days before the show until aftermovie uploads close.
  function shareOn(now) {
    var up = uploadProject(now);
    return !!(up && up.sched && now < up.sched.aftermovieCloses && up.sched.firstStart - now <= BAR_DAYS * DAY);
  }
  // The nav's first tab (to the home page's Next Show section): its label, or '' with no scheduled show.
  function nextTab(now) {
    var f = featured(now);
    if (!f) return '';
    if (f.kind === 'latest') return 'Latest show';
    return stageAt(now, f.event.sched).phase === 'live' ? 'Happening now' : 'Next show';
  }

  // The galleries' order and the home page's photo-less "share your footage" card.
  function aftermovies() {
    var seen = {}, out = [];
    events().forEach(function (e) {
      if (e.aftermovie && !seen[e.aftermovie]) { seen[e.aftermovie] = 1; out.push({ title: e.name, meta: 'COMMUNITY AFTERMOVIE', yt: e.aftermovie }); }
    });
    (ravers().aftermovies || []).forEach(function (m) {
      var id = m && ytId(m.yt);
      if (id && !seen[id]) { seen[id] = 1; out.push({ title: m.title || '', meta: m.meta || '', yt: id }); }
    });
    return out;
  }

  // ---------- stages ----------
  // Where a show is at `now`. The upload page's status box uses label/headline/copy/countdownLabel;
  // the home page uses phase, mini and accepting. accepting: aftermovie footage is being taken.
  function stageAt(now, s) {
    if (!isFinite(now)) throw new TypeError('A valid timestamp is required.');
    var n = s.nights.length, multi = n > 1;
    var who = s.event || 'The show';
    var nightName = function (k) { return multi ? 'Night ' + (k + 1) : 'The show'; };
    for (var k = 0; k < n; k++) {
      var nt = s.nights[k];
      if (now < nt.start) {
        if (k === 0) return {
          id: 'before-night1', phase: 'countdown', label: 'Before the show', headline: 'The countdown is on.',
          copy: who + ' is almost here. Get ready to capture the moments that make our community.',
          countdownLabel: nightName(0) + ' starts in', target: nt.start, targetLabel: nightName(0) + ' starts',
          galleryOnly: false, party: false, accepting: false, mini: '', miniCount: nightName(0) + ' starts in'
        };
        return {
          id: 'between-nights', phase: 'countdown', label: 'Between the nights', headline: 'Day ' + (k + 1) + ' coming up!',
          copy: 'Night ' + k + ' was just the beginning. Rest up, save your clips, and get ready to do it all again.',
          countdownLabel: 'Night ' + (k + 1) + ' starts in', target: nt.start, targetLabel: 'Night ' + (k + 1) + ' starts',
          galleryOnly: false, party: false, accepting: true, mini: 'Day ' + (k + 1) + ' coming up', miniCount: 'Night ' + (k + 1) + ' starts in'
        };
      }
      if (now < nt.end) {
        var nye = dayParts(nt.start).month === 'Dec' && dayParts(nt.start).day === '31';
        return {
          id: 'night' + (k + 1), phase: 'live', label: nightName(k) + ' is live', headline: "It's party time!",
          copy: k === 0
            ? nightName(0) + ' is here. Enjoy the music, look out for each other, and bring your favorite moments back to Colorado Ravers.'
            : 'Night ' + (k + 1) + ' is here. ' + (nye ? 'Celebrate the countdown and capture' : 'Enjoy the music and capture') + ' the moments you want the community to remember.',
          target: null, targetLabel: nightName(k) + ' ends', milestone: nt.end,
          galleryOnly: false, party: true, accepting: true, mini: nightName(k), miniCount: ''
        };
      }
    }
    var nights = n === 1 ? 'the show' : n === 2 ? 'both nights' : 'all ' + n + ' nights';
    if (now < s.editingStarts) return {
      id: 'collecting', phase: 'footage', label: 'Week 1 · Gathering footage', headline: 'Now accepting footage!',
      copy: 'Send us your favorite clips from ' + nights + '. This first week is dedicated to gathering footage before editing begins.',
      countdownLabel: 'Editing begins in', target: s.editingStarts, targetLabel: 'Editing begins',
      galleryOnly: false, party: false, accepting: true, mini: 'Now accepting footage', miniCount: 'Editing begins in'
    };
    if (now < s.lateWindowStarts) return {
      id: 'editing', phase: 'footage', label: 'Week 2 · In the edit', headline: 'Still accepting footage. Editing has begun.',
      copy: 'The community aftermovie is taking shape. You can still send your photos and videos while the edit is underway.',
      countdownLabel: 'Late submission window begins in', target: s.lateWindowStarts, targetLabel: 'Late window begins',
      galleryOnly: false, party: false, accepting: true, mini: 'Still accepting footage', miniCount: 'Late window begins in'
    };
    if (now < s.aftermovieCloses) return {
      id: 'late', phase: 'footage', label: 'Weeks 3–4 · Late submissions', headline: 'Late footage is still welcome.',
      copy: 'Editing is underway. Footage can still be submitted, but inclusion in the aftermovie cannot be confirmed.',
      countdownLabel: 'Aftermovie submissions close in', target: s.aftermovieCloses, targetLabel: 'Aftermovie submissions close',
      galleryOnly: false, party: false, accepting: true, mini: 'Late footage welcome', miniCount: 'Submissions close in'
    };
    return {
      id: 'gallery-only', phase: 'closed', label: 'Gallery photos welcome', headline: 'Aftermovie submissions are closed.',
      copy: 'Photo submissions are still welcome for hosting in the Colorado Ravers event gallery. Thank you for being part of the Colorado Ravers community. Aftermovie coming soon!',
      target: null, targetLabel: 'Aftermovie submissions closed', milestone: s.aftermovieCloses,
      galleryOnly: true, party: false, accepting: false, mini: 'Aftermovie coming soon', miniCount: ''
    };
  }

  function countdownParts(target, now) {
    var seconds = Math.max(0, Math.ceil((target - now) / 1000));
    var days = Math.floor(seconds / 86400); seconds %= 86400;
    var hours = Math.floor(seconds / 3600); seconds %= 3600;
    var minutes = Math.floor(seconds / 60); seconds %= 60;
    return { days: days, hours: hours, minutes: minutes, seconds: seconds };
  }

  // ---------- the countdown bar under the banner ----------
  // A show starting within the next 90 days (or happening now) gets the countdown. Otherwise, while
  // the latest show's footage window is open, the bar asks for footage. Once uploads close, no bar.
  var BAR_DAYS = 90;
  function bar(now) {
    var withSched = events().filter(function (e) { return e.sched; });
    var next = withSched.filter(function (e) { return now < e.sched.lastEnd && e.sched.firstStart - now <= BAR_DAYS * DAY; })
      .sort(function (a, b) { return a.sched.firstStart - b.sched.firstStart; })[0];
    if (next) return { kind: 'show', event: next, stage: stageAt(now, next.sched) };
    var picked = pickedUpload(now);   // the bar links to the upload page, so it follows the same pick
    var open = withSched.filter(function (e) { return e.sched.lastEnd <= now && now < e.sched.aftermovieCloses && (!picked || picked.id === e.id); })
      .sort(function (a, b) { return b.sched.lastEnd - a.sched.lastEnd; })[0];
    if (open) return { kind: 'upload', event: open, stage: stageAt(now, open.sched) };
    return null;
  }
  // What the bar shows: labels that take turns (one at a time) and a clock that always stays.
  function barView(now) {
    var b = bar(now);
    if (!b) return null;
    var e = b.event, st = b.stage, s = e.sched;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var clock = function (t) { var c = countdownParts(t, now); return c.days + 'D ' + pad(c.hours) + 'H ' + pad(c.minutes) + 'M ' + pad(c.seconds) + 'S'; };
    var md = function (t) { return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(t).toUpperCase(); };
    var name = (e.name || '').toUpperCase(), when = (e.date || datesLabel(s)).toUpperCase();
    if (b.kind === 'show' && st.phase === 'live') {
      return { kind: 'show', event: e, live: true, labels: [name, st.label.toUpperCase()], clock: "IT'S PARTY TIME!", aria: e.name + ': ' + st.label + '. It’s party time!' };
    }
    if (b.kind === 'show') {
      return { kind: 'show', event: e, live: false, labels: [name, when], clock: clock(st.target), aria: e.name + ', ' + (e.date || datesLabel(s)) + '. ' + st.countdownLabel + ' (countdown).' };
    }
    return { kind: 'upload', event: e, live: false, labels: ['SHARE YOUR FOOTAGE', name, 'UPLOADS CLOSE ' + md(s.aftermovieCloses)], clock: clock(s.aftermovieCloses),
      aria: 'Share your ' + e.name + ' footage. Uploads close ' + md(s.aftermovieCloses) + '.' };
  }

  // The show a page is about: /events/<id> (or an old /galleries/<id>), else ?e=<id> (the upload page,
  // or a page opened by file name).
  function currentId() {
    var m = /\/(?:events|galleries)\/([^\/?#]+)/.exec(location.pathname);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try { return new URLSearchParams(location.search).get('e') || ''; } catch (e) { return ''; }
  }

  window.XR_RAVERS = {
    events: events, find: find, currentId: currentId,
    featured: featured, uploadProject: uploadProject, aftermovies: aftermovies, bar: bar, barView: barView,
    eventLink: eventLink, footageOpen: footageOpen, shareOn: shareOn, founderNoteOn: founderNoteOn, nextTab: nextTab,
    scheduleOf: scheduleOf, datesLabel: datesLabel, stageAt: stageAt, countdownParts: countdownParts,
    ytId: ytId, timeZone: TZ
  };
})();
