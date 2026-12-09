// xRobot.media shop grid: live products from the Fourthwall store (shop.xrobot.media).
//
// Put an empty element on a page and this fills it with product cards:
//   <div data-xr-shop data-collection="colorado-ravers,all" data-limit="4"></div>
//   data-collection  Fourthwall collection slugs to try in order; the first one with products wins.
//                    "all" is Fourthwall's built-in collection of every public product. Default "all".
//   data-limit       most cards to show (default 8).
//   data-accent      hover / price colour (default #39FF14).
//   data-align       "center" to centre the cards when there are only a few.
//
// Products, prices, photos and "sold out" come straight from Fourthwall each visit, so adding or
// editing a product in the Fourthwall dashboard updates the site with no deploy. Checkout happens on
// the Fourthwall store. The storefront token below is Fourthwall's public, read-only token (it can
// only list products), so it's fine for it to be in the page.
(function () {
  'use strict';
  var TOKEN = 'ptkn_840cc897-80ef-4087-8b56-29b0d7079735';
  var API = 'https://storefront-api.fourthwall.com/v1';
  var SHOP = 'https://shop.xrobot.media';
  var CACHE_MS = 5 * 60 * 1000;
  var TIMEOUT_MS = 12000;
  var cache = {};    // slug -> Promise<products[]>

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

  function load(slug) {
    if (cache[slug]) return cache[slug];
    var key = 'xr-shop:' + slug, hit = store(key);
    if (hit && hit.t > Date.now() - CACHE_MS && Array.isArray(hit.p)) return (cache[slug] = Promise.resolve(hit.p));
    var url = API + '/collections/' + encodeURIComponent(slug) + '/products?size=50&currency=USD&storefront_token=' + encodeURIComponent(TOKEN);
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, TIMEOUT_MS);
    cache[slug] = fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (r.status === 404) return [];          // collection doesn't exist (yet)
      if (!r.ok) throw new Error('shop ' + r.status);
      return r.json();
    }).then(function (d) {
      var list = (Array.isArray(d) ? d : (d && d.results) || []).map(simplify).filter(Boolean);
      store(key, { t: Date.now(), p: list });
      return list;
    }).catch(function (e) {
      delete cache[slug];
      if (hit && Array.isArray(hit.p)) return hit.p;   // stale copy beats nothing
      throw e;
    }).finally(function () { if (timer) clearTimeout(timer); });
    return cache[slug];
  }

  function money(v, cur) {
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(v); }
    catch (e) { return '$' + Number(v).toFixed(2); }
  }

  function simplify(p) {
    if (!p || !p.slug) return null;
    if (p.access && p.access.type && p.access.type !== 'PUBLIC') return null;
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
      name: decode(p.name), slug: p.slug, imgs: imgs,
      price: lo == null ? '' : (lo !== hi ? 'From ' : '') + money(lo, cur),
      was: was && lo != null && was > lo ? money(was, cur) : '',
      soldOut: !!soldOut,
    };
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
      '.xr-shop-note a{color:var(--xr-shop-accent,#39FF14);font-weight:700;text-decoration:none}';

  function card(p) {
    var imgs = p.imgs.map(function (u, i) {
      return '<img src="' + esc(u) + '" alt="' + (i ? '' : esc(p.name)) + '" loading="lazy" decoding="async"' + (i ? ' aria-hidden="true"' : '') + '>';
    }).join('');
    return '<a class="xr-shop-card' + (p.soldOut ? ' out' : '') + '" href="' + SHOP + '/products/' + encodeURIComponent(p.slug) + '" target="_blank" rel="noopener">' +
      (p.soldOut ? '<span class="xr-shop-badge">SOLD OUT</span>' : '') +
      '<div class="xr-shop-img">' + imgs + '</div>' +
      '<div class="xr-shop-meta"><span class="xr-shop-name">' + esc(p.name) + '</span>' +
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
    if (el.getAttribute('data-accent')) el.style.setProperty('--xr-shop-accent', el.getAttribute('data-accent'));
    var slugs = (el.getAttribute('data-collection') || 'all').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var limit = parseInt(el.getAttribute('data-limit'), 10) || 8;
    el.setAttribute('aria-busy', 'true');
    paint(el, new Array(Math.min(limit, 4) + 1).join('<div class="xr-shop-skel" aria-hidden="true"></div>'));
    var i = 0;
    (function next() {
      var slug = slugs[i++];
      if (!slug) {
        paint(el, note('New merch is on the way. <a href="' + SHOP + '" target="_blank" rel="noopener">Visit the shop ↗</a>'));
        return el.removeAttribute('aria-busy');
      }
      load(slug).then(function (list) {
        if (!list.length) return next();
        paint(el, list.slice(0, limit).map(card).join(''));
        el.removeAttribute('aria-busy');
      }, function () {
        paint(el, note('The shop couldn’t be loaded right now. <a href="' + SHOP + '" target="_blank" rel="noopener">Open the shop ↗</a>'));
        el.removeAttribute('aria-busy');
      });
    })();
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
