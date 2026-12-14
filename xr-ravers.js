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

  window.XR_RAVERS = {
    events: events,
    find: find,
    currentId: currentId,
    upcoming: function () { return events().filter(function (e) { return e.upcoming; })[0] || null; },
    aftermovies: function () { return (ravers().aftermovies || []).filter(function (m) { return m && m.yt; }); }
  };
})();
