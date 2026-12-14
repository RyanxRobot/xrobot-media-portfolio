/* Colorado Ravers (coloradoravers.xrobot.media): shared helpers for the Ravers pages.
   Loaded in each Ravers page's <head>, after data/photography.js and data/ravers.js.

   Events and aftermovies live in data/ravers.js. A photo that is also on the Photography page
   (same file path) takes its title, caption and date from data/photography.js, and an event's date,
   place and write-up fall back to the Photography page's event info, so nothing is written twice.

   Addresses on the Ravers site (see netlify.toml):
     /                      home        (xRobot Ravers.dc.html)
     /galleries/<event id>  a gallery   (xRobot Ravers Gallery.dc.html)
     /upload                share your footage (xRobot Ravers Upload.html) */
(function () {
  'use strict';

  function ravers() { return (window.XR_DATA && window.XR_DATA.ravers) || {}; }
  function liveMusic() {
    try { return window.XR_DATA.photography.cats.filter(function (c) { return c.key === 'concerts'; })[0] || null; }
    catch (e) { return null; }
  }
  // Camera file names (IMG_1234, a UUID...) aren't captions.
  var RAW = /^(IMG|DSC|DSCF|MVI|GOPR|A\d{5,})[\s_-]*\d*$|^[0-9A-F]{8}( [0-9A-F]{4}){3} [0-9A-F]{12}$/i;
  function clean(s) { s = String(s || '').trim(); return RAW.test(s) ? '' : s; }

  function events() {
    var lm = liveMusic();
    var byPath = {};
    ((lm && lm.photos) || []).forEach(function (p) { if (p && p.src) byPath[p.src] = p; });
    var info = (lm && lm.eventInfo) || {};
    return (ravers().events || []).map(function (e) {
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
      return {
        id: String(e.id || ''),
        name: e.name || '',
        date: e.date || inf.date || '',
        place: e.place || inf.place || '',
        blurb: e.blurb || '',
        about: (e.about && e.about.length ? e.about : inf.about) || [],
        upcoming: !!e.upcoming,
        cover: e.cover || (photos[0] && photos[0].src) || '',
        photos: photos,
        href: '/galleries/' + encodeURIComponent(String(e.id || ''))
      };
    }).filter(function (e) { return e.id; });
  }

  function find(id) {
    var all = events();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  // The event a gallery page shows: /galleries/<id>, or ?e=<id> when the page is opened by its file name.
  function currentId() {
    var m = /\/galleries\/([^\/?#]+)/.exec(location.pathname);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try { return new URLSearchParams(location.search).get('e') || ''; } catch (e) { return ''; }
  }

  // ---------- the upcoming show's schedule and stages ----------
  // From the "schedule" of the upcoming event in data/ravers.js, as timestamps. null if there is none.
  var SCHEDULE_KEYS = ['night1Start', 'night1End', 'night2Start', 'night2End', 'editingStarts', 'lateWindowStarts', 'aftermovieCloses'];
  function schedule() {
    var e = (ravers().events || []).filter(function (x) { return x && x.upcoming && x.schedule; })[0];
    if (!e) return null;
    var out = { timeZone: e.schedule.timeZone || 'America/Denver', event: e.name || '' };
    for (var i = 0; i < SCHEDULE_KEYS.length; i++) {
      var t = Date.parse(e.schedule[SCHEDULE_KEYS[i]]);
      if (!isFinite(t)) return null;
      out[SCHEDULE_KEYS[i]] = t;
    }
    return Object.freeze(out);
  }

  // Where the show is at `now`. The upload page's status box uses the full wording; the home page's
  // compact countdown uses mini (a short status) with miniCount (what the countdown counts to).
  function stageAt(now, s) {
    if (!isFinite(now)) throw new TypeError('A valid timestamp is required.');
    if (now < s.night1Start) return {
      id: 'before-night1', label: 'Before the show', headline: 'The countdown is on.',
      copy: 'Decadence is almost here. Get ready to capture the moments that make our community.',
      countdownLabel: 'Night 1 starts in', target: s.night1Start, targetLabel: 'Night 1 starts', galleryOnly: false, party: false,
      mini: '', miniCount: 'Night 1 starts in'
    };
    if (now < s.night1End) return {
      id: 'night1', label: 'Night 1 is live', headline: "It's party time!",
      copy: 'Night 1 is here. Enjoy the music, look out for each other, and bring your favorite moments back to Colorado Ravers.',
      target: null, targetLabel: 'Night 1 ends', milestone: s.night1End, galleryOnly: false, party: true,
      mini: 'Night 1', miniCount: ''
    };
    if (now < s.night2Start) return {
      id: 'between-nights', label: 'Between the nights', headline: 'Day 2 coming up!',
      copy: 'Night 1 was just the beginning. Rest up, save your clips, and get ready to do it all again.',
      countdownLabel: 'Night 2 starts in', target: s.night2Start, targetLabel: 'Night 2 starts', galleryOnly: false, party: false,
      mini: 'Day 2 coming up', miniCount: 'Night 2 starts in'
    };
    if (now < s.night2End) return {
      id: 'night2', label: 'Night 2 is live', headline: "It's party time!",
      copy: 'Night 2 is here. Celebrate the countdown and capture the moments you want the community to remember.',
      target: null, targetLabel: 'Night 2 ends', milestone: s.night2End, galleryOnly: false, party: true,
      mini: 'Night 2', miniCount: ''
    };
    if (now < s.editingStarts) return {
      id: 'collecting', label: 'Week 1 · Gathering footage', headline: 'Now accepting footage!',
      copy: 'Send us your favorite clips from both nights. This first week is dedicated to gathering footage before editing begins.',
      countdownLabel: 'Editing begins in', target: s.editingStarts, targetLabel: 'Editing begins', galleryOnly: false, party: false,
      mini: 'Now accepting footage', miniCount: 'Editing begins in'
    };
    if (now < s.lateWindowStarts) return {
      id: 'editing', label: 'Week 2 · In the edit', headline: 'Still accepting footage. Editing has begun.',
      copy: 'The community aftermovie is taking shape. You can still send your photos and videos while the edit is underway.',
      countdownLabel: 'Late submission window begins in', target: s.lateWindowStarts, targetLabel: 'Late window begins', galleryOnly: false, party: false,
      mini: 'Still accepting footage', miniCount: 'Late window begins in'
    };
    if (now < s.aftermovieCloses) return {
      id: 'late', label: 'Weeks 3–4 · Late submissions', headline: 'Late footage is still welcome.',
      copy: 'Editing is underway. Footage can still be submitted, but inclusion in the aftermovie cannot be confirmed.',
      countdownLabel: 'Aftermovie submissions close in', target: s.aftermovieCloses, targetLabel: 'Aftermovie submissions close', galleryOnly: false, party: false,
      mini: 'Late footage welcome', miniCount: 'Submissions close in'
    };
    return {
      id: 'gallery-only', label: 'Gallery photos welcome', headline: 'Aftermovie submissions are closed.',
      copy: 'Photo submissions are still welcome for hosting in the Colorado Ravers event gallery. Thank you for being part of the Colorado Ravers community. Aftermovie coming soon!',
      target: null, targetLabel: 'Aftermovie submissions closed', milestone: s.aftermovieCloses, galleryOnly: true, party: false,
      mini: 'Aftermovie coming soon', miniCount: ''
    };
  }

  function countdownParts(target, now) {
    var seconds = Math.max(0, Math.ceil((target - now) / 1000));
    var days = Math.floor(seconds / 86400); seconds %= 86400;
    var hours = Math.floor(seconds / 3600); seconds %= 3600;
    var minutes = Math.floor(seconds / 60); seconds %= 60;
    return { days: days, hours: hours, minutes: minutes, seconds: seconds };
  }

  window.XR_RAVERS = {
    events: events,
    find: find,
    currentId: currentId,
    upcoming: function () { return events().filter(function (e) { return e.upcoming; })[0] || null; },
    aftermovies: function () { return (ravers().aftermovies || []).filter(function (m) { return m && m.yt; }); },
    schedule: schedule,
    stageAt: stageAt,
    countdownParts: countdownParts
  };
})();
