// xRobot.media shop grid: live products from the Fourthwall store (shop.xrobot.media).
//
// Put an empty element on a page and this fills it with product cards:
//   <div data-xr-shop data-collection="colorado-ravers,all" data-limit="4"></div>
//   data-collection  Fourthwall collection addresses to try in order; the first one with products wins.
//                    "all" is Fourthwall's built-in collection of every public product. Default "all".
//   data-limit       most cards to show (default 8; per row in the row layouts below).
//   data-accent      hover / price colour (default #39FF14).
//   data-align       "center" to centre the cards when there are only a few.
//   data-collection-match  instead of data-collection: one titled row per collection whose address
//                    contains this as whole words, e.g. "colorado-ravers" picks new-colorado-ravers-merch,
//                    colorado-ravers-legacy-remix and colorado-ravers-legacy, so a collection made later
//                    shows up on its own. Rows follow the collection order in the Fourthwall dashboard,
//                    products keep their order inside each collection, a product already shown in an
//                    earlier row isn't repeated, and empty collections are left out.
//   data-collection-prefix  older form of the above: addresses that start with this.
//   data-exclude     leave out products that are in any collection matched like data-collection-match
//                    (e.g. "digital-art", so digital downloads stay out of a merch feed).
//   data-balance     single-grid feeds: newest releases first, but products in collections matching this
//                    (e.g. "colorado-ravers") and everything else each keep at least a third of the cards
//                    while they have products, so one brand's run of releases can't crowd out the other.
//   data-kind        "digital": cards say DIGITAL DOWNLOAD and show the whole artwork uncropped.
//   data-empty       "hide": show nothing at all (no placeholder, no note) until there are products, and
//                    nothing if the shop can't be reached. For sections that shouldn't exist until launch.
//
// Products, prices, photos and "sold out" come straight from Fourthwall, so adding or editing a product
// in the Fourthwall dashboard updates the site with no deploy. Only products Fourthwall marks Public are
// shown, and anything named "sample". Hidden collections aren't visible to this public token at all:
// Fourthwall answers "not found", so a collection appears on the site once it's set to visible.
// Freshness: a new visit asks Fourthwall directly (its servers cache answers for about a minute). A
// reload in the same tab reuses that tab's copy for up to 4 minutes, so changes show within about 5.
// If Fourthwall can't be reached, the tab's last copy is shown instead of an error.
// Checkout happens on the Fourthwall store. The storefront token below is Fourthwall's public,
// read-only token (it can only list products), so it's fine for it to be in the page.
(function () {
  'use strict';
  var TOKEN = 'ptkn_840cc897-80ef-4087-8b56-29b0d7079735';
  var API = 'https://storefront-api.fourthwall.com/v1';
  var SHOP = 'https://shop.xrobot.media';
  var CACHE_MS = 4 * 60 * 1000;
  var TIMEOUT_MS = 12000;
  var PAGE_SIZE = 50, MAX_PAGES = 8;   // Fourthwall lists in pages; up to 400 products a collection
  var KEY = 'xr-shop2:';               // sessionStorage prefix (v2: products carry id and date)
  var cache = {};                      // this page's requests, by name

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Fourthwall sends names HTML-escaped (e.g. "&amp;"); decode once so they aren't double-escaped.
  function decode(s) {
    var t = document.createElement('textarea'); t.innerHTML = String(s || ''); return t.value;
  }

  function store(k, v) { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // One request: the JSON, or null for "not found" (a collection that doesn't exist or is hidden).
  function getJSON(url) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, TIMEOUT_MS);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('shop ' + r.status);
      return r.json();
    }).finally(function () { if (timer) clearTimeout(timer); });
  }
  // Every page of a list. Fourthwall numbers pages from 0.
  function getAll(url) {
    var out = [];
    function page(n) {
      return getJSON(url + '&size=' + PAGE_SIZE + '&page=' + n).then(function (d) {
        if (d === null) return out;
        var rs = Array.isArray(d) ? d : (d && d.results) || [];
        out = out.concat(rs);
        return d && d.paging && d.paging.hasNextPage && rs.length && n + 1 < MAX_PAGES ? page(n + 1) : out;
      });
    }
    return page(0);
  }
  // A list kept in this tab for CACHE_MS; on failure the tab's last copy, however old, beats nothing.
  function cached(name, fetcher) {
    if (cache[name]) return cache[name];
    var key = KEY + name, hit = store(key), now = Date.now();
    if (hit && Array.isArray(hit.v) && hit.t > now - CACHE_MS && hit.t <= now) return (cache[name] = Promise.resolve(hit.v));
    cache[name] = fetcher().then(function (v) {
      store(key, { t: Date.now(), v: v });
      return v;
    }, function (e) {
      delete cache[name];
      if (hit && Array.isArray(hit.v)) return hit.v;
      throw e;
    });
    return cache[name];
  }

  function load(slug) {
    return cached('c:' + slug, function () {
      return getAll(API + '/collections/' + encodeURIComponent(slug) + '/products?currency=USD&storefront_token=' + encodeURIComponent(TOKEN))
        .then(function (rs) { return rs.map(simplify).filter(Boolean); });
    });
  }
  // Every visible collection in the store (name, address, description), in dashboard order.
  function collections() {
    return cached('~collections', function () {
      return getAll(API + '/collections?storefront_token=' + encodeURIComponent(TOKEN)).then(function (rs) {
        return rs.filter(function (c) { return c && c.slug; }).map(function (c) {
          return { slug: String(c.slug), name: decode(c.name || c.slug), about: decode(c.description || '').replace(/<[^>]*>/g, '').trim() };
        });
      });
    });
  }

  function money(v, cur) {
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(v); }
    catch (e) { return '$' + Number(v).toFixed(2); }
  }

  function simplify(p) {
    if (!p || !p.slug) return null;
    if (p.access && p.access.type && p.access.type !== 'PUBLIC') return null;
    var name = decode(p.name);
    if (/\bsamples?\b/i.test(name)) return null;
    var vs = p.variants || [];
    var prices = vs.map(function (v) { return v.unitPrice && v.unitPrice.value; }).filter(function (x) { return typeof x === 'number'; });
    if (!prices.length && p.price && typeof p.price.value === 'number') prices = [p.price.value];   // bundles
    var cur = (vs[0] && vs[0].unitPrice && vs[0].unitPrice.currency) || (p.price && p.price.currency) || 'USD';
    var lo = prices.length ? Math.min.apply(null, prices) : null, hi = prices.length ? Math.max.apply(null, prices) : null;
    var soldOut = (p.state && /SOLD/i.test(p.state.type || '')) ||
      (vs.length > 0 && vs.every(function (v) { return v.stock && v.stock.type === 'LIMITED' && !(v.stock.inStock > 0); }));
    var was = vs[0] && vs[0].compareAtPrice && vs[0].compareAtPrice.value;
    var imgs = (p.images || []).map(function (i) { return i.transformedUrl || i.url; }).filter(Boolean).slice(0, 2);
    return {
      id: String(p.id || p.slug), t: Date.parse(p.createdAt || '') || 0,
      name: name, slug: p.slug, imgs: imgs,
      price: lo == null ? '' : (lo !== hi ? 'From ' : '') + money(lo, cur),
      was: was && lo != null && was > lo ? money(was, cur) : '',
      soldOut: !!soldOut,
    };
  }

  // "colorado-ravers" matches new-colorado-ravers-merch and colorado-ravers-legacy, not "all".
  function matcher(word) {
    word = String(word || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!word) return null;
    return function (slug) { slug = slug.toLowerCase(); return slug !== 'all' && ('-' + slug + '-').indexOf('-' + word + '-') !== -1; };
  }
  function prefixer(prefix) { return function (slug) { return slug !== 'all' && slug.indexOf(prefix) === 0; }; }

  // The collections a test picks, each with its products, in dashboard order.
  function rowsFor(test) {
    return collections().then(function (all) {
      return Promise.all(all.filter(function (c) { return test(c.slug); }).map(function (c) {
        return load(c.slug).then(function (list) { return { c: c, list: list }; }, function () { return { c: c, list: [], failed: true }; });
      }));
    });
  }
  // Ids of the products in collections matching `word` (data-exclude, data-balance); null if unknown.
  function members(word) {
    var test = matcher(word);
    if (!test) return Promise.resolve(null);
    return rowsFor(test).then(function (rows) {
      var ids = {};
      rows.forEach(function (r) { r.list.forEach(function (p) { ids[p.id] = 1; }); });
      return ids;
    }, function () { return null; });
  }

  // Newest first. With `inA` (product ids of one side), each side keeps at least a third of the cards
  // while it has products; the rest go to the newest of either.
  function pick(list, limit, inA) {
    var sorted = list.slice().sort(function (a, b) { return b.t - a.t; });
    if (sorted.length <= limit || !inA) return sorted.slice(0, limit);
    var quota = Math.ceil(limit / 3), chosen = {}, n = 0;
    function take(p) { if (!chosen[p.id] && n < limit) { chosen[p.id] = 1; n++; } }
    sorted.filter(function (p) { return inA[p.id]; }).slice(0, quota).forEach(take);
    sorted.filter(function (p) { return !inA[p.id]; }).slice(0, quota).forEach(take);
    sorted.forEach(take);
    return sorted.filter(function (p) { return chosen[p.id]; });
  }

  // Cards live in a shadow root: the page framework (React) owns the box itself and never sees or
  // removes what's inside, and the shop's styles can't leak into the rest of the page.
  var CSS =
      ':host{display:block}' +
      '.xr-shop-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:16px}' +
      ':host([data-align=center]) .xr-shop-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),280px));justify-content:center}' +
      ':host([data-align=center]) .xr-shop-note{text-align:center}' +
      '.xr-shop-card{position:relative;display:block;text-decoration:none;color:#f2f2f0;border:1px solid rgba(255,255,255,0.1);background:#111114;transition:border-color .25s ease,transform .25s ease}' +
      '.xr-shop-card:hover,.xr-shop-card:focus-visible{border-color:var(--xr-shop-accent,#39FF14);transform:translateY(-2px)}' +
      '.xr-shop-card:focus-visible{outline:2px solid var(--xr-shop-accent,#39FF14);outline-offset:3px}' +
      '.xr-shop-img{position:relative;aspect-ratio:3/4;overflow:hidden;background:#17171b}' +
      '.xr-shop-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;transition:opacity .45s ease,transform .6s ease}' +
      '.xr-shop-img img+img{opacity:0}' +
      // Product photos often have see-through backgrounds, so the first photo must fade out while
      // the second fades in, or both show at once.
      '@media (hover:hover){.xr-shop-card:hover .xr-shop-img img{transform:scale(1.03)}' +
      '.xr-shop-card:hover .xr-shop-img img:first-child:not(:only-child){opacity:0}.xr-shop-card:hover .xr-shop-img img+img{opacity:1}}' +
      '.xr-shop-meta{padding:12px 14px 14px;display:flex;flex-direction:column;gap:6px}' +
      '.xr-shop-name{font-size:14px;font-weight:700;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
      '.xr-shop-price{font-size:13px;font-weight:700;letter-spacing:0.03em;color:var(--xr-shop-accent,#39FF14)}' +
      '.xr-shop-price s{color:#7a7a77;font-weight:500;margin-left:6px}' +
      '.xr-shop-badge{position:absolute;top:10px;left:10px;z-index:1;padding:5px 9px;font-size:11px;font-weight:800;letter-spacing:0.1em;background:rgba(10,10,12,0.8);color:#fff;border:1px solid rgba(255,255,255,0.25)}' +
      '.xr-shop-card.out .xr-shop-img img{filter:grayscale(1);opacity:.55}' +
      '.xr-shop-skel{aspect-ratio:3/4;background:linear-gradient(100deg,#141418 30%,#1d1d22 50%,#141418 70%);background-size:300% 100%;animation:xrShopSkel 1.4s ease-in-out infinite;border:1px solid rgba(255,255,255,0.06)}' +
      '@keyframes xrShopSkel{0%{background-position:100% 0}100%{background-position:0 0}}' +
      '@media (prefers-reduced-motion:reduce){.xr-shop-skel{animation:none}.xr-shop-card,.xr-shop-img img{transition:none}}' +
      '.xr-shop-note{grid-column:1/-1;font-size:14px;color:#9a9a97;padding:8px 0}' +
      '.xr-shop-note a{color:var(--xr-shop-accent,#39FF14);font-weight:700;text-decoration:none}' +
      // row layouts: a titled row per collection
      '.xr-shop-grid.xr-shop-rows{display:block}' +
      '.xr-shop-row+.xr-shop-row{margin-top:40px}' +
      '.xr-shop-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 14px;margin:0 0 16px}' +
      ':host([data-align=center]) .xr-shop-head{justify-content:center;text-align:center}' +
      '.xr-shop-title{font-family:Anton,"Arial Narrow",sans-serif;font-size:22px;line-height:1.1;letter-spacing:0.02em;text-transform:uppercase;color:#fff;text-decoration:none}' +
      '.xr-shop-title:hover,.xr-shop-title:focus-visible{color:var(--xr-shop-accent,#39FF14)}' +
      '.xr-shop-count{font-size:12px;font-weight:700;letter-spacing:0.1em;color:#8f8f8c}' +
      '.xr-shop-about{flex-basis:100%;font-size:13px;line-height:1.6;color:#9a9a97;margin:0}' +
      // data-kind="digital": downloads, set apart from the physical merch above them
      '.xr-shop-digital{margin-top:clamp(48px,6vw,72px);padding-top:clamp(36px,5vw,52px);border-top:1px solid rgba(255,255,255,0.08)}' +
      '.xr-shop-kicker{font-size:12px;font-weight:700;letter-spacing:0.12em;color:var(--xr-shop-accent,#39FF14);margin:0 0 10px}' +
      ':host([data-align=center]) .xr-shop-kicker{text-align:center}' +
      '.xr-shop-card.dig .xr-shop-img img{object-fit:contain}' +
      '.xr-shop-kind{font-size:11px;font-weight:700;letter-spacing:0.1em;color:#8f8f8c;text-transform:uppercase}' +
      // Phones: two cards a row instead of one, so a dozen products isn't a long scroll. Centred
      // feeds keep a lone card centred.
      '@media (max-width:520px){' +
        '.xr-shop-grid{grid-template-columns:repeat(auto-fill,minmax(calc(50% - 5px),1fr));gap:10px}' +
        ':host([data-align=center]) .xr-shop-grid{grid-template-columns:repeat(auto-fit,calc(50% - 5px))}' +
        '.xr-shop-meta{padding:10px 10px 12px;gap:5px}' +
        '.xr-shop-name{font-size:13px}' +
        '.xr-shop-price{font-size:12px}' +
        '.xr-shop-badge{top:7px;left:7px;right:7px;width:max-content;max-width:calc(100% - 14px);box-sizing:border-box;padding:4px 6px;font-size:9px;letter-spacing:0.08em}' +
        '.xr-shop-kind{font-size:10px;letter-spacing:0.06em}' +
        '.xr-shop-title{font-size:20px}' +
      '}';

  function card(p, o) {
    var dig = o.kind === 'digital';
    var imgs = p.imgs.map(function (u, i) {
      return '<img src="' + esc(u) + '" alt="' + (i ? '' : esc(p.name)) + '" loading="lazy" decoding="async"' + (i ? ' aria-hidden="true"' : '') + '>';
    }).join('');
    var badge = p.soldOut ? 'SOLD OUT' : dig ? 'DIGITAL DOWNLOAD' : '';
    return '<a class="xr-shop-card' + (p.soldOut ? ' out' : '') + (dig ? ' dig' : '') + '" href="' + SHOP + '/products/' + encodeURIComponent(p.slug) + '" target="_blank" rel="noopener">' +
      (badge ? '<span class="xr-shop-badge">' + badge + '</span>' : '') +
      '<div class="xr-shop-img">' + imgs + '</div>' +
      '<div class="xr-shop-meta"><span class="xr-shop-name">' + esc(p.name) + '</span>' +
      (dig ? '<span class="xr-shop-kind">Digital download · nothing ships</span>' : '') +
      (p.price ? '<span class="xr-shop-price">' + esc(p.price) + (p.was ? '<s>' + esc(p.was) + '</s>' : '') + '</span>' : '') +
      '</div></a>';
  }

  function note(html) { return '<div class="xr-shop-note">' + html + '</div>'; }

  function paint(el, html) { el.__xrShop.grid.innerHTML = html; }

  function fill(el) {
    if (el.__xrShop || !el.attachShadow) return;
    var root = el.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' + CSS + '</style><div class="xr-shop-grid" part="grid"></div>';
    el.__xrShop = { grid: root.querySelector('.xr-shop-grid') };
    function attr(n) { return (el.getAttribute(n) || '').trim(); }
    if (attr('data-accent')) el.style.setProperty('--xr-shop-accent', attr('data-accent'));
    var match = attr('data-collection-match'), prefix = attr('data-collection-prefix');
    var o = {
      slugs: (attr('data-collection') || 'all').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
      limit: parseInt(attr('data-limit'), 10) || 8,
      kind: attr('data-kind'), hide: attr('data-empty') === 'hide',
      exclude: attr('data-exclude'), balance: attr('data-balance'),
      brand: (match || prefix).replace(/-+$/, '').replace(/-/g, ' '),
    };
    var test = match ? matcher(match) : prefix ? prefixer(prefix) : null;
    el.setAttribute('aria-busy', 'true');
    paint(el, o.hide ? '' : new Array(Math.min(o.limit, 4) + 1).join('<div class="xr-shop-skel" aria-hidden="true"></div>'));
    (test ? fillRows(el, test, o) : fillGrid(el, o)).then(function (shown) {
      if (!shown) {
        el.__xrShop.grid.className = 'xr-shop-grid';
        paint(el, o.hide ? '' : note('New merch is on the way. <a href="' + SHOP + '" target="_blank" rel="noopener">Visit the shop ↗</a>'));
      }
    }, function () {
      el.__xrShop.grid.className = 'xr-shop-grid';
      paint(el, o.hide ? '' : note('The shop couldn’t be loaded right now. <a href="' + SHOP + '" target="_blank" rel="noopener">Open the shop ↗</a>'));
    }).then(function () { el.removeAttribute('aria-busy'); });
  }

  // The first collection in data-collection that has products, minus data-exclude, picked by pick().
  function fillGrid(el, o) {
    var i = 0;
    function next() {
      var slug = o.slugs[i++];
      if (!slug) return Promise.resolve([]);
      return load(slug).then(function (list) { return list.length ? list : next(); });
    }
    return Promise.all([next(), members(o.exclude), o.balance ? members(o.balance) : null]).then(function (r) {
      var out = r[1] || {}, seen = {};
      var list = r[0].filter(function (p) { if (out[p.id] || seen[p.id]) return false; seen[p.id] = 1; return true; });
      list = pick(list, o.limit, r[2]);
      if (!list.length) return false;
      paint(el, list.map(function (p) { return card(p, o); }).join(''));
      return true;
    });
  }

  // One titled row per collection the test picks. The row title drops a leading brand name when a
  // name of its own follows ("Colorado Ravers Legacy Remix" -> "Legacy Remix", but "Digital Art by
  // Lycii" stays whole).
  function fillRows(el, test, o) {
    return Promise.all([rowsFor(test), members(o.exclude)]).then(function (r) {
      var out = r[1] || {}, seen = {};
      if (r[0].length && r[0].every(function (row) { return row.failed; })) throw new Error('shop unavailable');
      var rows = r[0].map(function (row) {
        var list = row.list.filter(function (p) { return !out[p.id] && !seen[p.id]; });
        var shown = list.slice(0, o.limit);
        shown.forEach(function (p) { seen[p.id] = 1; });
        return { c: row.c, n: list.length, shown: shown };
      }).filter(function (row) { return row.shown.length; });
      if (!rows.length) return false;
      el.__xrShop.grid.className = 'xr-shop-grid xr-shop-rows' + (o.kind === 'digital' ? ' xr-shop-digital' : '');
      paint(el, (o.kind === 'digital' ? '<div class="xr-shop-kicker">DIGITAL DOWNLOADS</div>' : '') + rows.map(function (row) {
        var title = row.c.name, brand = o.brand.toLowerCase();
        if (brand && title.toLowerCase().indexOf(brand) === 0) {
          var rest = title.slice(brand.length).replace(/^[\s:·|–—-]+/, '');
          if (/^[A-Z0-9]/.test(rest)) title = rest;
        }
        return '<section class="xr-shop-row" aria-label="' + esc(row.c.name) + '"><div class="xr-shop-head">' +
          '<a class="xr-shop-title" href="' + SHOP + '/collections/' + encodeURIComponent(row.c.slug) + '" target="_blank" rel="noopener">' + esc(title) + ' ↗</a>' +
          '<span class="xr-shop-count">' + row.n + (row.n === 1 ? ' ITEM' : ' ITEMS') + '</span>' +
          (row.c.about ? '<p class="xr-shop-about">' + esc(row.c.about) + '</p>' : '') +
          '</div><div class="xr-shop-grid">' + row.shown.map(function (p) { return card(p, o); }).join('') + '</div></section>';
      }).join(''));
      return true;
    });
  }

  // Only fill boxes the page framework has already drawn (data-dc-tpl). The raw template inside
  // <x-dc> must be left untouched or the framework fails to render the page.
  function scan() {
    var els = document.querySelectorAll('[data-xr-shop]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.__xrShop && (el.hasAttribute('data-dc-tpl') || !el.closest('x-dc'))) fill(el);
    }
  }

  var queued = false;
  function schedule() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; scan(); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule); else schedule();
  if (window.MutationObserver) new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
})();
