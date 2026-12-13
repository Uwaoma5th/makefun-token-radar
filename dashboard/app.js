// Token Radar's dashboard, model radar-4. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a filterable table, a per-protocol detail drawer,
// the live-token view set apart, and a model view that shows the held-out evidence.
// No network: every byte it shows is in data.js.
//
// What radar-4 changed, and the evidence printed on the Model tab (all of it recomputed
// from the snapshot inside the run, deterministic 5-fold cross-validation, fold = slug hash):
//   - Accounting: all 758 protocols partitioned exactly — 198 ranked pre-token (40/40
//     watchlist + 158 early), 416 with a token on record set aside (128 with a positive
//     market cap), 144 pre-token excluded as wrapped/staked/bridged/versioned products
//     (128 by category, 11 versioned pools, 5 wrapped/staked names). 198+416+144 = 758.
//   - Value: Huber log-log size curve (slope 0.552, so value grows sublinearly with TVL)
//     plus category residuals shrunk n/(n+20), fitted on the 128 live-token protocols.
//     Held out, it beats the radar-2 median-multiple baseline on the same folds:
//     log-RMSE 2.108 vs 2.385, median |log error| 1.265 vs 1.633, within 2x 29.7% vs 23.4%.
//     Every row carries the held-out interquartile band, 0.30x-4.02x its launch value —
//     wide, because the data is wide; the board says so instead of faking precision.
//   - Odds: Platt-calibrated logistic regression for "a token is on record" over all 758
//     protocols, widened in radar-4 with nonlinear size/age, the primary chain's shrunk
//     token rate, indicators for the fifteen largest categories and age/size buckets.
//     Held out: AUC 0.779 (radar-3: 0.759), Brier 0.190 against a 0.248 base rate,
//     calibration quintiles predicted 0.20/0.41/0.57/0.71/0.86 vs actual
//     0.22/0.35/0.59/0.74/0.85.
//   - Rank key is expected value = launch value x launch odds, so size alone no longer
//     wins: Steakhouse Financial leads at $32.4M expected value on 29% odds, while
//     Polymarket International's 71% odds lift it to #3. Seven ranked rows whose sibling
//     already trades (GMX, MANTA, MEZO, SOLV, HARD, LOAN, FT) are flagged, odds halved.
//   - Farm plans are costed: capital, gas per transaction by chain, hours at a stated
//     $15/hour, 2% capital-risk charge, all-in total, break-even as bps of launch value,
//     and a FARM (49) / WATCH (115) / SKIP (34) verdict from stated thresholds.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', watch: false, tab: 'pre-token', sort: 'ev', dir: -1, selected: null };

  // Compact row order, as lib/model.ts writes it: rank, slug, name, category, chains, tvl,
  // 7d, age, expected value, launch value, band low, band high, launch odds, odds before
  // haircut, sibling tokens, verdict, watchlist, capital, gas total, hours, hold days,
  // total cost, break-even bps, size-curve value, category residual, category sample, steps.
  function R(a) {
    return {
      rank: a[0], slug: a[1], name: a[2], category: a[3], chains: a[4], tvl_usd: a[5],
      change_7d: a[6], age_days: a[7], ev_usd: a[8], launch_value_usd: a[9],
      band_low_usd: a[10], band_high_usd: a[11], launch_odds: a[12], odds_before: a[13],
      siblings: a[14], verdict: a[15], watchlist: a[16], capital_usd: a[17],
      gas_total_usd: a[18], hours: a[19], hold_days: a[20], total_cost_usd: a[21],
      break_even_bps: a[22], size_curve_usd: a[23], category_residual: a[24],
      category_sample: a[25], farm_steps: a[26]
    };
  }
  function L(a) {
    return { slug: a[0], name: a[1], category: a[2], chains: a[3], tvl_usd: a[4], mcap_usd: a[5], change_7d: a[6] };
  }
  var ROWS = DATA.rows.map(R);
  var LIVE = DATA.live.map(L);
  var ACC = DATA.accounting;
  var VAL = DATA.validation;

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtOdds(n) { return Math.round(n * 100) + '%'; }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('verdict')) state.verdict = params.get('verdict');
    if (params.get('watch') === '1') state.watch = true;
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.watch) params.set('watch', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return ROWS.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'value') { av = a.launch_value_usd; bv = b.launch_value_usd; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else { av = a.ev_usd; bv = b.ev_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' }),
        el('span', { text: 'ranked by expected value' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: ACC.total + ' protocols accounted for, ' + ACC.ranked + ' pre-token ranked by expected value' }),
        el('p', { text: 'Every protocol in the snapshot is exactly one of: ranked pre-token, token already on record, or a wrapped/staked/bridged product of a token that trades. Ranked rows are priced by a sublinear size curve, weighted by calibrated launch odds — value if it launches, times the chance it does. The watchlist is the floor (' + ACC.watchlist_ranked + '/' + DATA.watchlist_size + ' covered); ' + ACC.early_ranked + ' early rows below it are ranked too.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Ranked pre-token' }), el('b', { text: String(ACC.ranked) })),
        el('div', { class: 'fact' }, el('span', { text: 'Token on record, set aside' }), el('b', { text: String(ACC.token_on_record) })),
        el('div', { class: 'fact' }, el('span', { text: 'Wrapped/staked/versioned, excluded' }), el('b', { text: String(ACC.excluded_wrapped_category + ACC.excluded_versioned_pool + ACC.excluded_wrapped_name + ACC.excluded_exchange_product) })),
        el('div', { class: 'fact' }, el('span', { text: 'Accounting total' }), el('b', { text: ACC.ranked + ' + ' + ACC.token_on_record + ' + ' + (ACC.total - ACC.ranked - ACC.token_on_record) + ' = ' + ACC.total })),
        el('div', { class: 'fact' }, el('span', { text: 'Verdicts FARM / WATCH / SKIP' }), el('b', { text: DATA.verdict_counts.FARM + ' / ' + DATA.verdict_counts.WATCH + ' / ' + DATA.verdict_counts.SKIP }))
      )
    );
  }

  function spotlight() {
    var top = ROWS.slice(0, 3);
    return el('section', { class: 'spot', 'aria-label': 'Top three by expected value' }, top.map(function (r) {
      var why = (r.category || 'Other') + ' · ' + fmtUsd(r.tvl_usd) + ' TVL · ' + fmtAge(r.age_days) + ' with no token · ' + fmtUsd(r.launch_value_usd) + ' if it launches (band ' + fmtUsd(r.band_low_usd) + '–' + fmtUsd(r.band_high_usd) + ')';
      return el('button', { type: 'button', class: 'spot-card', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'rank', text: 'Rank ' + r.rank + ' · ' + r.verdict + ' · ' + fmtOdds(r.launch_odds) + ' launch odds' }),
        el('h3', { text: r.name }),
        el('span', { class: 'val', text: fmtUsd(r.ev_usd) + ' expected value' }),
        el('span', { class: 'why', text: why })
      );
    }));
  }

  function controls() {
    var categories = Array.from(new Set(ROWS.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(ROWS.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () {
      state.q = search.value; writeHash(); render();
      var again = document.getElementById('q');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    });
    function select(id, label, values, current, onchange) {
      var node = el('select', { id: id, 'aria-label': label },
        values.map(function (v) { return el('option', { value: v[0], text: v[1], selected: v[0] === current ? 'selected' : null }); })
      );
      node.addEventListener('change', function () { onchange(node.value); writeHash(); render(); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), node);
    }
    var watchCheck = el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: state.watch ? 'checked' : null, 'aria-label': 'Watchlist only' }),
      'Watchlist only'
    );
    watchCheck.querySelector('input').addEventListener('change', function (e) { state.watch = e.target.checked; writeHash(); render(); });
    function tab(name, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === name ? 'true' : 'false', text: label, onclick: function () { state.tab = name; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      select('category', 'Category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; }),
      select('chain', 'Chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain, function (v) { state.chain = v; }),
      select('verdict', 'Verdict', [['all', 'All verdicts'], ['FARM', 'FARM'], ['WATCH', 'WATCH'], ['SKIP', 'SKIP']], state.verdict, function (v) { state.verdict = v; }),
      watchCheck,
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, tab('pre-token', 'Pre-token'), tab('live', 'Live token'), tab('model', 'Model'))),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? LIVE.length + ' of ' + ACC.token_on_record + ' token-on-record shown' : 'held-out evidence' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function verdictBadge(r) {
    var cls = r.verdict === 'FARM' ? 'badge farm' : r.verdict === 'WATCH' ? 'badge watch' : 'badge skip';
    return el('span', { class: cls, text: r.verdict + (r.watchlist ? ' · watchlist' : '') });
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.watch = false; writeHash(); render(); } })
      ));
    }
    var max = ROWS[0].ev_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var sub = (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') +
        (r.siblings.length ? ' · sibling ' + r.siblings.join('/') + ' already trades, odds halved' : '');
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: sub }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', null, el('div', { class: 'name' },
          el('span', { class: 'num', text: fmtUsd(r.launch_value_usd) }),
          el('span', { class: 'sub', text: 'band ' + fmtUsd(r.band_low_usd) + '–' + fmtUsd(r.band_high_usd) })
        )),
        el('td', { class: 'num', text: fmtOdds(r.launch_odds) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.ev_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.ev_usd) })
        )),
        el('td', null, verdictBadge(r))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols by expected value (launch value x launch odds). Select a row for its model, band and costed farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('ev', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('value', 'Value if it launches'),
            sortHeader('odds', 'Launch odds'),
            sortHeader('ev', 'Expected value'),
            el('th', { scope: 'col', text: 'Verdict' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    LIVE.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'badge', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token on record: ' + ACC.token_on_record + ' protocols set aside from the ranking (' + ACC.token_with_market_cap + ' with a positive market cap — those fit the size curve). Largest shown; their market cap is a fact, not a model.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function factRow(label, value) {
    return el('div', { class: 'fact' }, el('span', { text: label }), el('b', { text: value }));
  }

  function modelPanel() {
    var excluded = ACC.excluded_wrapped_category + ACC.excluded_versioned_pool + ACC.excluded_wrapped_name + ACC.excluded_exchange_product;
    var calibration = VAL.calibration.map(function (c) { return c.predicted.toFixed(2) + '→' + c.actual.toFixed(2); }).join('  ');
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How the ranking is computed — and how well it held out' }),
      el('p', { class: 'sub', text: 'One function scores every row; no name is special-cased. Both models are cross-validated inside the run on deterministic folds (slug hash mod 5), so every score below is held out, not fitted-and-graded on the same rows.' }),
      el('div', { class: 'formula' },
        'launch value = exp(' + VAL.size_curve_intercept + ' + ' + VAL.size_curve_slope + ' x (log TVL − 18) + shrunk category residual)   ·   expected value = launch value x launch odds'
      ),
      el('div', { class: 'model-grid' },
        el('div', { class: 'facts' },
          el('h3', { text: 'Value model vs radar-2 baseline (' + VAL.value_train_rows + ' live-token rows, held out)' }),
          factRow('Log-RMSE, radar-4 size curve', VAL.value_log_rmse.toFixed(3)),
          factRow('Log-RMSE, median-multiple baseline', VAL.baseline_log_rmse.toFixed(3)),
          factRow('Median |log error|, radar-4 / baseline', VAL.value_median_abs_log_error.toFixed(3) + ' / ' + VAL.baseline_median_abs_log_error.toFixed(3)),
          factRow('Within 2x of actual, radar-4 / baseline', Math.round(VAL.value_within_2x * 100) + '% / ' + Math.round(VAL.baseline_within_2x * 100) + '%'),
          factRow('Held-out band on every row (IQR)', VAL.band_low_factor.toFixed(2) + 'x – ' + VAL.band_high_factor.toFixed(2) + 'x launch value'),
          factRow('Size-curve slope (1 = linear in TVL)', String(VAL.size_curve_slope))
        ),
        el('div', { class: 'facts' },
          el('h3', { text: 'Launch-odds model, radar-4 (' + VAL.odds_rows + ' protocols, held out)' }),
          factRow('AUC', VAL.odds_auc.toFixed(3)),
          factRow('Brier score / base-rate Brier', VAL.odds_brier.toFixed(3) + ' / ' + VAL.odds_base_brier.toFixed(3)),
          factRow('Calibration quintiles predicted→actual', calibration),
          factRow('Sibling-flagged ranked rows (odds halved)', String(ACC.sibling_flagged_ranked)),
          factRow('Verdicts FARM / WATCH / SKIP', DATA.verdict_counts.FARM + ' / ' + DATA.verdict_counts.WATCH + ' / ' + DATA.verdict_counts.SKIP),
          factRow('Farm costing', 'gas by chain + 2% capital risk + time at $15/hour')
        )
      ),
      el('p', { class: 'sub', text: 'Accounting: ' + ACC.ranked + ' ranked (' + ACC.watchlist_ranked + ' watchlist + ' + ACC.early_ranked + ' early) + ' + ACC.token_on_record + ' token on record + ' + excluded + ' excluded (' + ACC.excluded_wrapped_category + ' wrapped/staked/bridged/CEX category, ' + ACC.excluded_versioned_pool + ' versioned pools, ' + ACC.excluded_wrapped_name + ' wrapped/staked names) = ' + ACC.total + '. Odds are a readiness prior — how often a protocol that looks like this already carries a token — not a promise that this one will. The band is wide because launch values are wide; a point estimate without it would be false precision. Verdicts: FARM needs odds ≥34% and expected value ≥$5M (never for a sibling-flagged row), WATCH odds ≥15% and ≥$1M, else SKIP.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function equationRow(label, value) {
    return el('div', null, el('span', { text: label }), el('b', { class: 'num', text: value }));
  }

  function openDetail(slug) {
    var row = ROWS.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var siblingNote = row.siblings.length
      ? ' Sibling ' + row.siblings.join('/') + ' already trades, so odds are halved from ' + fmtOdds(row.odds_before) + ' (hygiene haircut).'
      : '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · ' + row.verdict + (row.watchlist ? ' · watchlist' : ' · early') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Expected value = launch value x launch odds' }),
      el('div', { class: 'equation' },
        equationRow('TVL', fmtUsd(row.tvl_usd)),
        equationRow('Age with no token', fmtAge(row.age_days)),
        equationRow('7d change', fmtPct(row.change_7d)),
        equationRow('Size-curve value', fmtUsd(row.size_curve_usd)),
        equationRow('Category residual (n=' + row.category_sample + ', shrunk)', (row.category_residual >= 0 ? '+' : '') + row.category_residual.toFixed(3)),
        equationRow('Value if it launches', fmtUsd(row.launch_value_usd)),
        equationRow('Held-out band', fmtUsd(row.band_low_usd) + ' – ' + fmtUsd(row.band_high_usd)),
        equationRow('Launch odds', fmtOdds(row.launch_odds)),
        equationRow('Expected value', fmtUsd(row.ev_usd))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': Huber size curve (slope ' + VAL.size_curve_slope + ') fitted on ' + VAL.value_train_rows + ' live-token protocols; odds Platt-calibrated, held-out AUC ' + VAL.odds_auc.toFixed(3) + '.' + siblingNote + ' An estimate with a stated band, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Costed farm plan — ' + row.verdict }),
      el('div', { class: 'equation' },
        equationRow('Capital in position', '$' + row.capital_usd),
        equationRow('Gas, all transactions', '$' + row.gas_total_usd.toFixed(2)),
        equationRow('Time', row.hours + ' hours over ' + row.hold_days + ' days'),
        equationRow('All-in cost ($15/h time, 2% risk)', '$' + row.total_cost_usd.toFixed(2)),
        equationRow('Break-even', '$' + row.total_cost_usd.toFixed(2) + ' = ' + row.break_even_bps + ' bps of launch value')
      ),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre-token') shell.appendChild(spotlight());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') shell.appendChild(boardTable());
    else if (state.tab === 'live') shell.appendChild(liveTable());
    else shell.appendChild(modelPanel());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
