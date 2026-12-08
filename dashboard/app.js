// Launch Radar dashboard (model orbit-2). Pure static rendering from
// window.RADAR, written by main.ts from the same board as board.json:
// no fetch, no network, no framework. Features: text search, category and
// chain filters, watchlist and growth toggles, a minimum-TVL filter,
// click-to-sort columns, a per-protocol detail view (hash routed) with the
// full model breakdown and farm plan, and a separate live-token table that
// is shown at market value and never mixed into the ranking.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows;
  var watchSet = {};
  (R.watchlist || []).forEach(function (s) { watchSet[s] = 1; });
  var state = { q: '', cat: '', chain: '', minTvl: 0, watchOnly: false, growOnly: false, key: 'rank', dir: 1 };
  var $ = function (id) { return document.getElementById(id); };

  function fmtUsd(n) {
    if (n === null || n === undefined) return '-';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return '-';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isWatch(r) { return watchSet[r.slug] === 1; }

  function fillFilters() {
    var cats = {}, chains = {};
    rows.forEach(function (r) {
      if (r.category) cats[r.category] = 1;
      r.chains.forEach(function (c) { chains[c] = 1; });
    });
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o);
    });
    Object.keys(chains).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o);
    });
  }

  function visible() {
    var q = state.q.toLowerCase();
    return rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (state.watchOnly && !isWatch(r)) return false;
      if (state.growOnly && !(r.change_7d !== null && r.change_7d > 0)) return false;
      return true;
    });
  }

  function sorted(list) {
    var k = state.key, d = state.dir;
    return list.slice().sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      if (typeof x === 'string') return d * (x < y ? -1 : x > y ? 1 : 0);
      return d * (x - y);
    });
  }

  function markSort() {
    document.querySelectorAll('#board th').forEach(function (th) {
      var base = th.getAttribute('data-label') || th.textContent;
      th.setAttribute('data-label', base);
      th.textContent = base + (th.getAttribute('data-k') === state.key ? (state.dir === 1 ? ' \u2191' : ' \u2193') : '');
    });
  }

  function renderBoard() {
    markSort();
    var list = sorted(visible());
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols';
    var html = '';
    list.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (isWatch(r) ? ' <span class="pill watch">watchlist</span>' : '') + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '-') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : '') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + (r.age_days === null ? '-' : r.age_days) + '</td>' +
        '<td class="num val">' + fmtUsd(r.implied_value_usd) + '</td>' +
        '<td>' + r.chains.slice(0, 3).map(function (c) { return '<span class="pill">' + esc(c) + '</span>'; }).join('') +
        (r.chains.length > 3 ? '<span class="slug">+' + (r.chains.length - 3) + '</span>' : '') + '</td></tr>';
    });
    $('rows').innerHTML = html || '<tr><td colspan="8">No protocol matches these filters.</td></tr>';
  }

  function renderLive() {
    var html = '';
    R.live.forEach(function (r) {
      html += '<tr data-slug=""><td><span class="name">' + esc(r.name) + '</span></td><td>' +
        esc(r.symbol || '-') + '</td><td>' + esc(r.category || '-') + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : '') + '">' + fmtPct(r.change_7d) + '</td></tr>';
    });
    $('liveRows').innerHTML = html;
  }

  function detail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) { showBoard(); return; }
    var m = r.model;
    var check = Math.round(r.tvl_usd * m.base_multiple * m.growth_multiplier * m.maturity_multiplier * m.diversity_multiplier);
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('detail').innerHTML =
      '<article class="detailCard"><h2>' + esc(r.name) + ' <span class="slug">#' + r.rank + ' - ' + esc(r.slug) + '</span></h2>' +
      '<p class="hint">' + esc(r.category || 'Uncategorised') + ' - records no token in the snapshot' + (isWatch(r) ? ' - on the snapshot watchlist' : ' - early find below the watchlist floor') + ' - listed ' +
      esc(r.listed_at || 'date unknown') + ' - chains: ' + r.chains.map(esc).join(', ') + '</p>' +
      '<div class="kv">' +
      '<div><b>' + fmtUsd(r.implied_value_usd) + '</b><span>Implied launch value</span></div>' +
      '<div><b>' + fmtUsd(r.tvl_usd) + '</b><span>TVL</span></div>' +
      '<div><b>' + fmtPct(r.change_7d) + '</b><span>TVL change, 7 days</span></div>' +
      '<div><b>' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + '</b><span>Running with no token</span></div>' +
      '<div><b>' + r.farm_steps.length + ' steps</b><span>Farm plan below</span></div>' +
      '</div>' +
      '<h3>Model breakdown (orbit-2)</h3>' +
      '<p class="formula">implied = TVL ' + fmtUsd(r.tvl_usd) + ' x category ' + m.base_multiple +
      ' x growth ' + m.growth_multiplier + ' (7d ' + fmtPct(m.growth_pct) + ', saturating curve)' +
      ' x maturity ' + m.maturity_multiplier + ' (log age)' +
      ' x diversity ' + m.diversity_multiplier + ' (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')' +
      ' = ' + fmtUsd(check) + '</p>' +
      '<p class="hint">The formula recomputed from the rounded multipliers printed here lands on the board value (within $1 of rounding).</p>' +
      '<h3>How to farm ' + esc(r.name) + '</h3><ol class="steps">' + steps + '</ol>' +
      '</article>';
    $('boardView').hidden = true;
    $('detailView').hidden = false;
    window.scrollTo(0, 0);
  }

  function showBoard() {
    $('detailView').hidden = true;
    $('boardView').hidden = false;
  }

  function applyFilterLink(query) {
    // Deep link to a filtered board, e.g. #/f/grow=1&cat=Lending - the same
    // controls a reader can set by hand, driven from the address bar.
    var p = {};
    query.split('&').forEach(function (kv) {
      var at = kv.indexOf('=');
      if (at > 0) p[decodeURIComponent(kv.slice(0, at))] = decodeURIComponent(kv.slice(at + 1));
    });
    if (p.q !== undefined) { state.q = p.q; $('q').value = p.q; }
    if (p.cat !== undefined) { state.cat = p.cat; $('cat').value = p.cat; }
    if (p.chain !== undefined) { state.chain = p.chain; $('chain').value = p.chain; }
    if (p.min !== undefined) { state.minTvl = Number(p.min) || 0; $('minTvl').value = String(state.minTvl); }
    if (p.watch !== undefined) { state.watchOnly = p.watch === '1'; $('watchOnly').checked = state.watchOnly; }
    if (p.grow !== undefined) { state.growOnly = p.grow === '1'; $('growOnly').checked = state.growOnly; }
    showBoard();
    renderBoard();
  }

  function route() {
    var h = window.location.hash;
    if (h.indexOf('#/p/') === 0) detail(decodeURIComponent(h.slice(4)));
    else if (h.indexOf('#/f/') === 0) applyFilterLink(h.slice(4));
    else showBoard();
  }

  function bind() {
    $('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
    $('cat').addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); });
    $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
    $('minTvl').addEventListener('change', function (e) { state.minTvl = Number(e.target.value); renderBoard(); });
    $('watchOnly').addEventListener('change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });
    $('growOnly').addEventListener('change', function (e) { state.growOnly = e.target.checked; renderBoard(); });
    document.querySelectorAll('#board th').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-k');
        if (!k) return;
        if (state.key === k) state.dir = -state.dir;
        else { state.key = k; state.dir = k === 'name' || k === 'category' ? 1 : -1; if (k === 'rank') state.dir = 1; }
        renderBoard();
      });
    });
    $('rows').addEventListener('click', function (e) {
      var tr = e.target.closest('tr');
      if (tr && tr.getAttribute('data-slug')) window.location.hash = '#/p/' + tr.getAttribute('data-slug');
    });
    $('back').addEventListener('click', function () { window.location.hash = ''; showBoard(); });
    window.addEventListener('hashchange', route);
  }

  function stats() {
    var top = rows[0];
    $('stats').innerHTML =
      '<div class="stat"><b>' + rows.length + '</b><span>Board rows</span></div>' +
      '<div class="stat"><b>' + R.watchlist_size + '</b><span>Watchlist covered</span></div>' +
      '<div class="stat"><b>' + R.early_size + '</b><span>Early, below floor</span></div>' +
      '<div class="stat"><b>' + (top ? fmtUsd(top.implied_value_usd) : '-') + '</b><span>Top implied value</span></div>' +
      '<div class="stat"><b>' + R.as_of + '</b><span>Snapshot date</span></div>';
    $('foot').textContent = 'Data: ' + R.source + '. Board: ' + R.board_size + ' pre-token protocols (' +
      R.watchlist_size + ' watchlist + ' + R.early_size + ' early below the $50M floor), ' + R.live_size +
      ' live-token protocols set aside. Model ' + R.model_version + ': ' + R.model_note;
  }

  fillFilters();
  bind();
  stats();
  renderBoard();
  renderLive();
  route();
})();
