/* Token Radar — Field Manual (radar-4). Reads window.RADAR from data.js.
   Sortable columns, search, category filter, min-TVL filter, row detail,
   live-token toggle. No network: every number comes from the snapshot. */
(function () {
  'use strict';
  var D = window.RADAR;
  var rows = D.rows;
  var live = D.live || [];
  var state = { q: '', cat: '', minTvl: 0, showLive: false, sortKey: 'rank', sortDir: 1, selected: null };

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(v) { return (v === null || v === undefined) ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function netFmt(v) {
    if (v === null || v === undefined) return '—';
    var sign = v < 0 ? '−' : '';
    var a = Math.abs(v);
    return sign + (a >= 1000 ? money(a) : '$' + a.toFixed(2));
  }

  /* ---- cover evidence, filled from the fitted model, never hardcoded ---- */
  (function fillCover() {
    var m = D.model, L = D.ledger;
    function set(k, v) { var el = document.querySelector('[data-f="' + k + '"]'); if (el) el.textContent = v; }
    set('asof', D.as_of); set('rows', L.ranked); set('watch', L.watchlist_covered + '/' + L.watchlist);
    set('below', L.below_floor); set('a', m.size_curve.a.toFixed(2)); set('b', m.size_curve.b.toFixed(2));
    set('r2', m.size_curve.r2.toFixed(2)); set('comps', m.size_curve.comps); set('live', L.live_shown);
    var h = m.held_out, o = m.odds, ins = m.in_sample;
    var worth = rows.filter(function (r) { return r.net_per_hour_usd > 0; }).length;
    $('kpiMiss').textContent = (h[0].full_model_median_abs_error * 100).toFixed(1) + '% / ' + (h[1].full_model_median_abs_error * 100).toFixed(1) + '%';
    $('kpiCal').textContent = o.held_out_offset_0.mean_predicted.toFixed(2) + ' vs ' + o.held_out_offset_0.actual_rate.toFixed(2) + ' · ' + o.held_out_offset_1.mean_predicted.toFixed(2) + ' vs ' + o.held_out_offset_1.actual_rate.toFixed(2);
    $('kpiBrier').textContent = o.held_out_offset_0.brier.toFixed(2) + ' / ' + o.held_out_offset_1.brier.toFixed(2);
    $('kpiHeld').textContent = h[0].n + ' value · ' + o.held_out_offset_0.n + ' odds';
    $('kpiFarm').textContent = worth + ' of ' + rows.length;
    $('kpiWatch').textContent = L.watchlist_covered + '/' + L.watchlist;
    $('evidence').innerHTML =
      'SELF-CHECK — Held-out median miss <b>' + (h[0].full_model_median_abs_error * 100).toFixed(1) + '% / ' +
      (h[1].full_model_median_abs_error * 100).toFixed(1) + '%</b> (two splits; size curve alone ' +
      (h[0].size_curve_median_abs_error * 100).toFixed(1) + '% / ' + (h[1].size_curve_median_abs_error * 100).toFixed(1) +
      '%). Log-ratio bias ' + h[0].full_model_log_bias.toFixed(2) + ' / ' + h[1].full_model_log_bias.toFixed(2) +
      ' — the model is noisy; TVL alone is a weak predictor of market cap. ' +
      'Odds held-out AUC <b>' + o.held_out_offset_0.auc.toFixed(2) + ' / ' + o.held_out_offset_1.auc.toFixed(2) +
      '</b>, Brier ' + o.held_out_offset_0.brier.toFixed(2) + ' / ' + o.held_out_offset_1.brier.toFixed(2) +
      '. Ledger: <b>' + L.total + ' accounted</b>. Model radar-4.';
    var vrows = [
      ['Value model — median abs error', (ins.full_model_median_abs_error * 100).toFixed(1) + '%', (h[0].full_model_median_abs_error * 100).toFixed(1) + '% / ' + (h[1].full_model_median_abs_error * 100).toFixed(1) + '%'],
      ['Value model — log-ratio bias (median)', ins.full_model_log_bias.toFixed(2), h[0].full_model_log_bias.toFixed(2) + ' / ' + h[1].full_model_log_bias.toFixed(2)],
      ['Size curve alone — median abs error', (ins.size_curve_median_abs_error * 100).toFixed(1) + '%', (h[0].size_curve_median_abs_error * 100).toFixed(1) + '% / ' + (h[1].size_curve_median_abs_error * 100).toFixed(1) + '%'],
      ['Size curve — R²', m.size_curve.r2.toFixed(3), '—'],
      ['Odds — AUC', o.in_sample_auc.toFixed(3), o.held_out_offset_0.auc.toFixed(3) + ' / ' + o.held_out_offset_1.auc.toFixed(3)],
      ['Odds — Brier', o.in_sample_brier.toFixed(3), o.held_out_offset_0.brier.toFixed(3) + ' / ' + o.held_out_offset_1.brier.toFixed(3)],
      ['Odds — calibration (mean pred vs actual)', ins.odds_mean_predicted.toFixed(3) + ' vs ' + ins.odds_actual_rate.toFixed(3), o.held_out_offset_0.mean_predicted.toFixed(3) + ' vs ' + o.held_out_offset_0.actual_rate.toFixed(3) + ' · ' + o.held_out_offset_1.mean_predicted.toFixed(3) + ' vs ' + o.held_out_offset_1.actual_rate.toFixed(3)]
    ];
    $('validBody').innerHTML = vrows.map(function (r) {
      return '<tr><td>' + r[0] + '</td><td class="num">' + r[1] + '</td><td class="num"><b>' + r[2] + '</b></td></tr>';
    }).join('');
    var tag = ' <span class="tag">EXCLUDED</span>';
    var lrows = [
      ['Ranked — watchlist ' + L.watchlist_covered + '/' + L.watchlist + ' + below floor ' + L.below_floor, L.ranked, ''],
      ['Token-bearing ' + L.token_bearing + ' — ' + L.live_shown + ' shown live, ' + L.token_bearing_not_shown + ' not shown', L.token_bearing, ''],
      ['Recorded mcap of 0 or less', L.mcap_non_positive, tag],
      ['Token on record, no mcap', L.mcap_null_token_recorded, tag],
      ['Pre-token, excluded — category (Bridge, Liquid Staking/Restaking, Restaked BTC, Canonical Bridge, CEX)', L.pre_token_excluded_category, tag],
      ['Pre-token, excluded — wrapped / staked name', L.pre_token_excluded_wrapped_name, tag],
      ['Pre-token, excluded — exchange name', L.pre_token_excluded_exchange_name, tag],
      ['Pre-token, excluded — versioned name', L.pre_token_excluded_versioned, tag],
      ['Pre-token pool, not selected', L.pre_token_not_selected, ''],
      ['<b>TOTAL</b>', '<b>' + L.total + '</b>', '']
    ];
    $('ledgerTable').innerHTML = lrows.map(function (r) {
      return '<tr><td>' + r[0] + r[2] + '</td><td class="num">' + r[1] + '</td></tr>';
    }).join('');
    var sel = $('cat');
    D.categories.forEach(function (c) {
      var op = document.createElement('option'); op.value = c; op.textContent = c; sel.appendChild(op);
    });
  })();

  /* ---- filtering and sorting ---- */
  function visibleRows() {
    var list = state.showLive ? live.map(function (p, i) {
      return { rank: null, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, implied_value_usd: p.mcap_usd, age_days: null,
        odds: null, net_per_hour_usd: null, watchlist: false, live: true, order: i };
    }) : rows;
    var q = state.q.trim().toLowerCase();
    list = list.filter(function (r) {
      if (state.cat && r.category !== state.cat) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var k = state.sortKey, d = state.sortDir;
    var val = function (r) {
      if (k === 'rank') return r.rank === null ? 1e9 : r.rank;
      if (k === 'name') return r.name.toLowerCase();
      if (k === 'category') return (r.category || '').toLowerCase();
      if (k === 'tvl') return r.tvl_usd;
      if (k === 'change') return (r.change_7d === null ? -1e9 : r.change_7d);
      if (k === 'age') return (r.age_days === null ? -1 : r.age_days);
      if (k === 'odds') return (r.odds === null ? -1 : r.odds);
      if (k === 'implied') return r.implied_value_usd;
      if (k === 'net') return (r.net_per_hour_usd === null || r.net_per_hour_usd === undefined ? -1e9 : r.net_per_hour_usd);
      return r.rank;
    };
    return list.slice().sort(function (a, b) {
      var va = val(a), vb = val(b);
      return (va < vb ? -1 : va > vb ? 1 : (a.rank || 0) - (b.rank || 0)) * d;
    });
  }

  function render() {
    var list = visibleRows();
    var tb = document.querySelector('#board tbody');
    tb.innerHTML = list.map(function (r) {
      var chg = r.change_7d === null ? '—' : pct(r.change_7d);
      var cls = r.change_7d === null ? '' : (r.change_7d < 0 ? 'neg' : 'pos');
      var sel = state.selected === r.slug ? ' class="sel"' : '';
      var chainCell = (r.chains || []).slice(0, 3).join(', ') + ((r.chains || []).length > 3 ? ' +' + ((r.chains || []).length - 3) + ' more' : '');
      return '<tr data-slug="' + esc(r.slug) + '"' + sel + '>' +
        '<td>' + (r.rank === null ? '—' : r.rank) + '</td>' +
        '<td>' + esc(r.name) + (r.watchlist ? ' <span class="watch">WATCHLIST</span>' : '') +
        '<span class="sub2">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + esc(chainCell) + '</td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td class="' + cls + '">' + chg + '</td>' +
        '<td>' + (r.age_days === null ? '—' : r.age_days) + '</td>' +
        '<td>' + (r.odds === null ? '—' : r.odds.toFixed(3)) + '</td>' +
        '<td><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="' + (r.net_per_hour_usd === null || r.net_per_hour_usd === undefined ? '' : (r.net_per_hour_usd < 0 ? 'neg' : 'pos')) + '">' + netFmt(r.net_per_hour_usd) + '</td></tr>';
    }).join('');
    $('count').innerHTML = '<b>' + list.length + '</b> of ' + (state.showLive ? live.length + ' live' : rows.length) + ' rows';
    $('tableNote').textContent = state.showLive
      ? 'Live tokens, by market cap, for comparison only — never ranked as launches. Switch back to the pre-token board with the toggle.'
      : 'Click a column heading to sort. Click a row for its field sheet.';
    document.querySelectorAll('#board th[data-k]').forEach(function (th) {
      th.classList.toggle('sorted', th.getAttribute('data-k') === state.sortKey);
      th.textContent = th.textContent.replace(/ [▲▼]$/, '') + (th.getAttribute('data-k') === state.sortKey ? (state.sortDir === 1 ? ' ▲' : ' ▼') : '');
    });
  }

  /* ---- detail: the field sheet ---- */
  function showDetail(slug) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) r = rows[i];
    var box = $('detail');
    if (!r) { box.innerHTML = '<p class="detail-empty">Click a row for its field sheet: model breakdown, launch odds, and the costed farm plan with its $/hour verdict.</p>'; return; }
    state.selected = slug;
    var m = r.model;
    var verdict = r.farm_steps[r.farm_steps.length - 1];
    var steps = r.farm_steps.slice(0, -1);
    var net = r.net_per_hour_usd;
    var html = '<h2><span class="ranktag">RANK ' + r.rank + ' OF ' + rows.length + '</span> — ' + esc(r.name) + '</h2>' +
      '<p class="sub">' + esc(r.category || '—') + ' &middot; ' + esc(r.chains.join(', ')) + ' &middot; TVL ' + moneyFull(r.tvl_usd) +
      ' &middot; 7d ' + pct(r.change_7d) + ' &middot; Age ' + (r.age_days === null ? 'unknown' : r.age_days + ' days') +
      (r.watchlist ? ' &middot; <span class="watch">ON WATCHLIST</span>' : '') + '</p>';
    if (r.slug === 'usdd') html += '<p><span class="flag">STABLECOIN — A LAUNCH HERE WOULD BE A GOVERNANCE TOKEN, NOT A NEW STABLECOIN</span></p>';
    html += '<div class="detail-cols"><div><h3>MODEL BREAKDOWN — RADAR-4</h3>' +
      '<table class="break">' +
      '<tr><td>TVL</td><td>' + moneyFull(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Base multiple (' + esc(m.base_source) + ')</td><td>' + m.base_multiple.toFixed(3) + '</td></tr>' +
      '<tr><td>7-day growth</td><td>' + m.growth_pct.toFixed(1) + '% &rarr; &times;' + m.growth_multiplier.toFixed(3) + '</td></tr>' +
      '<tr><td>Maturity (' + (m.age_days === null ? 'age unknown, 365d assumed' : m.age_days + ' days') + ')</td><td>&times;' + m.maturity_multiplier.toFixed(3) + '</td></tr>' +
      '<tr><td>Chain (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')</td><td>&times;' + m.chain_multiplier.toFixed(3) + '</td></tr>' +
      '<tr><td>Size bonus</td><td>&times;' + m.size_bonus.toFixed(2) + '</td></tr>' +
      '<tr><td><b>Implied value</b></td><td><b>' + moneyFull(r.implied_value_usd) + '</b></td></tr>' +
      '</table>' +
      '<p class="oddsline">Launch odds <b>' + r.odds.toFixed(3) + '</b></p>' +
      '<p class="fine">Odds are fitted on the peers&rsquo; record: token-bearing protocols are the launched class, so a pre-token protocol&rsquo;s odds are how much it resembles launched peers. They are not a forecast of any team&rsquo;s plans.</p>' +
      '</div><div><h3>FARM PLAN — CHECKLIST</h3><ol class="plan">' +
      steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>' +
      '<div class="verdict' + (net < 0 ? ' neg' : '') + '"><span class="net">NET $' + net.toFixed(2) + ' / HOUR</span><p>' + esc(verdict) + '</p></div>' +
      '</div></div>';
    box.innerHTML = html;
    render();
  }

  /* ---- events ---- */
  document.querySelector('#board tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) showDetail(tr.getAttribute('data-slug'));
  });
  document.querySelectorAll('#board th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sortKey === k) state.sortDir = -state.sortDir;
      else { state.sortKey = k; state.sortDir = (k === 'name' || k === 'category') ? 1 : -1; }
      render();
    });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  $('minTvl').addEventListener('change', function (e) { state.minTvl = +e.target.value; render(); });
  $('liveBtn').addEventListener('click', function (e) {
    state.showLive = !state.showLive;
    e.target.textContent = state.showLive ? 'SHOW PRE-TOKEN BOARD' : 'SHOW LIVE TOKENS';
    e.target.setAttribute('aria-pressed', state.showLive ? 'true' : 'false');
    render();
  });

  /* Synchronous API for scripted states (screenshots, tests). */
  window.RADAR_UI = {
    selectSlug: function (slug) { showDetail(slug); },
    setCategory: function (c) { state.cat = c; $('cat').value = c; render(); },
    setMinTvl: function (v) { state.minTvl = v; render(); },
    setQuery: function (q) { state.q = q; $('q').value = q; render(); },
    render: render
  };

  render();
})();
