/*
 * app.js — the page layer.
 *
 * Reads window.COMPANIES, builds a search engine (js/search.js), and renders
 * the results, filters, empty states and CSV download. All matching logic lives
 * in search.js; this file only deals with the DOM and the URL.
 */
(function () {
  'use strict';

  var engine = Search.createEngine(window.COMPANIES || []);
  var ALL = engine.all();

  // ---- Element handles ------------------------------------------------------
  var el = {
    q: document.getElementById('q'),
    clearBtn: document.getElementById('clearBtn'),
    examples: document.getElementById('examples'),
    stateFilter: document.getElementById('stateFilter'),
    statusFilter: document.getElementById('statusFilter'),
    sortSelect: document.getElementById('sortSelect'),
    heading: document.getElementById('results-heading'),
    list: document.getElementById('resultList'),
    empty: document.getElementById('emptyState'),
    downloadBtn: document.getElementById('downloadBtn'),
    downloadLabel: document.getElementById('downloadLabel'),
    exportBtn: document.getElementById('exportResultsBtn'),
    toast: document.getElementById('toast'),
    recent: document.getElementById('recent'),
    insightsToggle: document.getElementById('insightsToggle'),
    insightsPanel: document.getElementById('insightsPanel'),
    insightsSub: document.getElementById('insightsSub'),
    chartStatus: document.getElementById('chartStatus'),
    chartStates: document.getElementById('chartStates'),
    chartYears: document.getElementById('chartYears'),
    chartCapital: document.getElementById('chartCapital'),
    drawer: document.getElementById('drawer'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    drawerClose: document.getElementById('drawerClose'),
    drawerBody: document.getElementById('drawerBody'),
    drawerTitle: document.getElementById('drawerTitle')
  };

  // ---- View state -----------------------------------------------------------
  var state = { query: '', state: '', status: '', sort: 'relevance' };
  var lastResults = [];

  // ---- Order the filters are shown in --------------------------------------
  var STATUS_ORDER = ['Active', 'Under Liquidation', 'Amalgamated', 'Strike Off'];

  var ALL_STATES = distinct(ALL.map(function (c) { return c.state; })).sort();
  var ALL_STATUSES = STATUS_ORDER.filter(function (s) {
    return ALL.some(function (c) { return c.status === s; });
  });

  function distinct(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) { if (!seen[v]) { seen[v] = 1; out.push(v); } });
    return out;
  }

  // ---- Formatting helpers ---------------------------------------------------
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function applyHighlight(text, ranges) {
    if (!ranges || !ranges.length) return escapeHtml(text);
    var sorted = ranges.slice().sort(function (a, b) { return a[0] - b[0]; });
    var out = '', pos = 0;
    sorted.forEach(function (r) {
      if (r[0] < pos) return;
      out += escapeHtml(text.slice(pos, r[0]));
      out += '<mark>' + escapeHtml(text.slice(r[0], r[1])) + '</mark>';
      pos = r[1];
    });
    out += escapeHtml(text.slice(pos));
    return out;
  }

  function formatCapital(n) {
    if (n >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
    if (n >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
    return '₹' + n.toLocaleString('en-IN');
  }

  function formatDate(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  // Private/Public Limited can be read straight out of the company number (CIN).
  function companyType(cin) {
    var code = cin.slice(12, 15).toUpperCase();
    if (code === 'PTC') return 'Private Limited';
    if (code === 'PLC') return 'Public Limited';
    if (code === 'LLP') return 'LLP';
    return '';
  }

  function statusBadgeClass(status) {
    if (status === 'Active') return 'badge--active';
    if (status === 'Strike Off') return 'badge--strike';
    if (status === 'Under Liquidation') return 'badge--liquidation';
    if (status === 'Amalgamated') return 'badge--amalgamated';
    return 'badge--state';
  }

  function plural(n, one, many) {
    return n === 1 ? one : (many || one + 's');
  }

  function truncate(s, n) {
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function isNarrowed() {
    return !!(state.query.trim() || state.state || state.status);
  }

  // ---- Rendering: result cards ---------------------------------------------
  function cardHtml(r) {
    var c = r.company;
    var type = companyType(c.cin);

    var oldHtml = c.old
      ? '<p class="company-old"><span class="tag">Formerly</span> ' +
        '<span class="company-old-name">' + applyHighlight(c.old, r.oldRanges) + '</span></p>'
      : '';

    var typeHtml = type ? '<span class="badge badge--type">' + escapeHtml(type) + '</span>' : '';

    return (
      '<li><article class="company-card" data-cin="' + escapeHtml(c.cin) + '">' +
        '<div class="card-main">' +
          '<h3 class="company-name"><button type="button" class="company-link" data-cin="' + escapeHtml(c.cin) + '" title="Open company profile">' +
            applyHighlight(c.name, r.nameRanges) + '</button></h3>' +
          oldHtml +
          '<div class="meta-row">' +
            '<span class="badge ' + statusBadgeClass(c.status) + '">' + escapeHtml(c.status) + '</span>' +
            '<span class="badge badge--state">' + escapeHtml(c.state) + '</span>' +
            typeHtml +
          '</div>' +
        '</div>' +
        '<div class="card-side">' +
          '<button type="button" class="cin" data-cin="' + escapeHtml(c.cin) + '" title="Copy company number">' +
            '<span>' + applyHighlight(c.cin, r.cinRanges) + '</span>' +
          '</button>' +
          '<div class="facts">' +
            '<span>Incorporated <span class="fact-strong">' + formatDate(c.inc) + '</span></span>' +
            '<span>Paid-up capital <span class="fact-strong">' + formatCapital(c.cap) + '</span></span>' +
          '</div>' +
        '</div>' +
      '</article></li>'
    );
  }

  // ---- Rendering: filters ---------------------------------------------------
  function renderFacets() {
    var facets = engine.facetCounts(state.query);
    var sCounts = facets.states || {};
    var stCounts = facets.statuses || {};

    // State dropdown
    var opts = ['<option value="">All states (' + (ALL.length) + ')</option>'];
    ALL_STATES.forEach(function (s) {
      var n = sCounts[s] || 0;
      opts.push('<option value="' + escapeHtml(s) + '"' + (state.state === s ? ' selected' : '') +
        (n === 0 ? ' disabled' : '') + '>' + escapeHtml(s) + ' (' + n + ')</option>');
    });
    el.stateFilter.innerHTML = opts.join('');

    // Status segmented control
    var total = Object.keys(stCounts).reduce(function (a, k) { return a + stCounts[k]; }, 0);
    var segs = [segBtn('', 'All', total)];
    ALL_STATUSES.forEach(function (s) {
      segs.push(segBtn(s, s, stCounts[s] || 0));
    });
    el.statusFilter.innerHTML = segs.join('');

    function segBtn(value, label, n) {
      return '<button type="button" class="seg-btn" data-status="' + escapeHtml(value) + '" ' +
        'aria-pressed="' + (state.status === value ? 'true' : 'false') + '">' +
        escapeHtml(label) + ' <span class="count">' + n + '</span></button>';
    }
  }

  // ---- Rendering: empty states ---------------------------------------------
  function renderEmpty() {
    var q = state.query.trim();
    var onlyFilters = !q && (state.state || state.status);

    if (onlyFilters) {
      var bits = [];
      if (state.state) bits.push(state.state);
      if (state.status) bits.push(state.status);
      el.empty.innerHTML =
        '<div class="empty-icon">' + iconSearchOff() + '</div>' +
        '<h2 class="empty-title">No companies match these filters</h2>' +
        '<p class="empty-text">There are no companies with ' +
          escapeHtml(bits.join(' + ')) + ' in the directory.</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn primary" data-action="clear-filters">Clear filters</button>' +
        '</div>';
      return;
    }

    // Searched but nothing matched.
    var suggest = engine.search({ query: state.query, state: state.state, status: state.status }).nearMisses;
    var suggestHtml = '';
    if (suggest && suggest.length) {
      suggestHtml =
        '<div class="suggestions"><p class="suggestions-title">Did you mean</p><ul class="suggestions-list">' +
        suggest.map(function (s) {
          var note = s.field === 'old' ? 'matched former name' : (s.field === 'cin' ? 'company number' : s.company.state);
          return '<li><button type="button" class="suggestion" data-suggest="' + escapeHtml(s.company.name) + '">' +
            '<span class="s-name">' + escapeHtml(s.company.name) + '</span>' +
            '<span class="s-note">' + escapeHtml(note) + '</span></button></li>';
        }).join('') +
        '</ul></div>';
    }

    el.empty.innerHTML =
      '<div class="empty-icon">' + iconSearchOff() + '</div>' +
      '<h2 class="empty-title">No companies match &ldquo;' + escapeHtml(truncate(q, 42)) + '&rdquo;</h2>' +
      '<p class="empty-text">We searched every company name, former name and company number. ' +
        'Here is what usually helps:</p>' +
      '<div class="empty-tips"><ul>' +
        '<li>Check the spelling &mdash; we allow small mistakes, but not many at once.</li>' +
        '<li>Try fewer words: <em>&ldquo;chandika&rdquo;</em> works better than the full registered name.</li>' +
        '<li>Search the <strong>company number (CIN)</strong> if you have it, e.g. <em>U63241UP2023PTC100000</em>.</li>' +
        '<li>' + (state.state || state.status ? 'Remove a filter &mdash; ' : '') +
          'old names are searchable too.</li>' +
      '</ul></div>' +
      '<div class="empty-actions">' +
        '<button type="button" class="btn primary" data-action="clear-all">Clear search</button>' +
      '</div>' +
      suggestHtml;
  }

  function iconSearchOff() {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/>' +
      '<line x1="8" y1="11" x2="14" y2="11"/></svg>';
  }

  // ---- Main render ----------------------------------------------------------
  function render() {
    var res = engine.search({
      query: state.query,
      state: state.state,
      status: state.status,
      sort: state.sort
    });
    lastResults = res.results;
    activeIndex = -1;

    renderFacets();
    renderInsights();

    // Heading
    var n = res.total;
    if (state.query.trim()) {
      el.heading.innerHTML = '<b>' + n + '</b> ' + plural(n, 'result') + ' for &ldquo;' +
        escapeHtml(truncate(state.query.trim(), 40)) + '&rdquo;';
    } else if (state.state || state.status) {
      el.heading.innerHTML = '<b>' + n + '</b> ' + plural(n, 'company', 'companies') + ' match your filters';
    } else {
      el.heading.innerHTML = '<b>' + n + '</b> companies in the directory';
    }

    // Download buttons
    el.downloadLabel.textContent = 'Download all ' + ALL.length + ' (CSV)';
    el.exportBtn.hidden = !isNarrowed();
    el.exportBtn.textContent = 'Export ' + n + ' result' + (n === 1 ? '' : 's');

    // Clear button
    el.clearBtn.hidden = !state.query;

    // Empty vs. list
    if (n === 0) {
      el.list.innerHTML = '';
      el.empty.hidden = false;
      renderEmpty();
      return;
    }

    el.empty.hidden = true;

    var note = '';
    if (!isNarrowed()) {
      note = '<li><div class="directory-note">' +
        '<strong>600 companies.</strong> Start typing a name, former name or company number &mdash; ' +
        'or use the filters above.' +
        '</div></li>';
    }

    el.list.innerHTML = note + res.results.map(cardHtml).join('');
  }

  // ---- CSV export -----------------------------------------------------------
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(rows) {
    var head = ['company_number', 'name', 'old_name', 'state', 'incorporated', 'status', 'paid_up_capital_inr'];
    var lines = [head.join(',')];
    rows.forEach(function (c) {
      lines.push([c.cin, c.name, c.old || '', c.state, c.inc, c.status, c.cap].map(csvCell).join(','));
    });
    return lines.join('\r\n');
  }

  function downloadCsv(rows, filename) {
    var blob = new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  // ---- URL sync (so a search can be shared/linked) --------------------------
  function readUrl() {
    var p = new URLSearchParams(window.location.search);
    state.query = p.get('q') || '';
    state.state = p.get('state') || '';
    state.status = p.get('status') || '';
    state.sort = p.get('sort') || 'relevance';
    el.q.value = state.query;
    el.sortSelect.value = state.sort;
  }

  function writeUrl() {
    try {
      var p = new URLSearchParams();
      if (state.query.trim()) p.set('q', state.query.trim());
      if (state.state) p.set('state', state.state);
      if (state.status) p.set('status', state.status);
      if (state.sort && state.sort !== 'relevance') p.set('sort', state.sort);
      var qs = p.toString();
      history.replaceState(null, '', qs ? '?' + qs : window.location.pathname);
    } catch (e) { /* some browsers block this on file:// — harmless */ }
  }

  // ---- Toast ----------------------------------------------------------------
  var toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    requestAnimationFrame(function () { el.toast.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('show');
      setTimeout(function () { el.toast.hidden = true; }, 250);
    }, 1800);
  }

  // ---- Company detail drawer ------------------------------------------------
  var lastFocused = null;

  function companyByCin(cin) {
    for (var i = 0; i < ALL.length; i++) if (ALL[i].cin === cin) return ALL[i];
    return null;
  }

  function yearsSince(iso) {
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return null;
    var y = new Date().getFullYear() - d.getFullYear();
    return y > 0 ? y : 0;
  }

  function drawerHtml(c) {
    var type = companyType(c.cin);
    var age = yearsSince(c.inc);

    var facts = [
      ['Company number', '<button type="button" class="cin" data-cin="' + escapeHtml(c.cin) + '" title="Copy company number">' + escapeHtml(c.cin) + '</button>'],
      ['Incorporated', escapeHtml(formatDate(c.inc)) + (age != null ? ' <span class="muted">(' + age + ' yrs)</span>' : '')],
      ['Paid-up capital', escapeHtml(formatCapital(c.cap))],
      ['State', escapeHtml(c.state)],
      ['Status', '<span class="badge ' + statusBadgeClass(c.status) + '">' + escapeHtml(c.status) + '</span>'],
      ['Type', type ? escapeHtml(type) : '&mdash;']
    ];
    var factsHtml = '<dl class="facts-grid">' + facts.map(function (f) {
      return '<div class="fact"><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>';
    }).join('') + '</dl>';

    var timeline = '';
    if (c.old) {
      timeline =
        '<section class="drawer-section">' +
          '<h3 class="drawer-h">Name history</h3>' +
          '<ol class="timeline">' +
            '<li class="timeline-item timeline-item--old">' +
              '<span class="timeline-dot" aria-hidden="true"></span>' +
              '<span class="timeline-body"><span class="timeline-label">Formerly</span>' +
              '<span class="timeline-name">' + escapeHtml(c.old) + '</span></span>' +
            '</li>' +
            '<li class="timeline-item timeline-item--now">' +
              '<span class="timeline-dot" aria-hidden="true"></span>' +
              '<span class="timeline-body"><span class="timeline-label">Now</span>' +
              '<span class="timeline-name">' + escapeHtml(c.name) + '</span></span>' +
            '</li>' +
          '</ol>' +
          '<p class="drawer-note">Searching either name finds this company.</p>' +
        '</section>';
    }

    var sim = engine.similar(c, 4);
    var simHtml = sim.length
      ? '<section class="drawer-section">' +
          '<h3 class="drawer-h">Similar companies</h3>' +
          '<ul class="similar-list">' + sim.map(function (s) {
            var why = s.shared
              ? s.shared + ' shared word' + (s.shared > 1 ? 's' : '')
              : 'same state &amp; status';
            return '<li><button type="button" class="similar-item" data-cin="' + escapeHtml(s.company.cin) + '">' +
              '<span class="similar-name">' + escapeHtml(s.company.name) + '</span>' +
              '<span class="similar-meta"><span class="similar-why">' + why + '</span>' +
              '<span class="similar-state">' + escapeHtml(s.company.state) + '</span></span>' +
            '</button></li>';
          }).join('') + '</ul>' +
        '</section>'
      : '';

    return (
      '<div class="drawer-badges">' +
        '<span class="badge ' + statusBadgeClass(c.status) + '">' + escapeHtml(c.status) + '</span>' +
        (type ? '<span class="badge badge--type">' + escapeHtml(type) + '</span>' : '') +
      '</div>' +
      '<h3 class="drawer-name">' + escapeHtml(c.name) + '</h3>' +
      factsHtml + timeline + simHtml
    );
  }

  function openDrawer(c) {
    if (!c) return;
    lastFocused = document.activeElement;
    el.drawerTitle.textContent = c.name;
    el.drawerBody.innerHTML = drawerHtml(c);
    el.drawer.hidden = false;
    el.drawerBackdrop.hidden = false;
    document.body.classList.add('drawer-open');
    requestAnimationFrame(function () {
      el.drawer.classList.add('open');
      el.drawerBackdrop.classList.add('open');
    });
    el.drawerClose.focus();
  }

  function closeDrawer() {
    if (el.drawer.hidden) return;
    el.drawer.classList.remove('open');
    el.drawerBackdrop.classList.remove('open');
    document.body.classList.remove('drawer-open');
    setTimeout(function () {
      el.drawer.hidden = true;
      el.drawerBackdrop.hidden = true;
      el.drawerBody.innerHTML = '';
    }, 220);
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  // ---- Insights: charts drawn from the current result set -------------------
  function countBy(rows, keyFn) {
    var m = Object.create(null);
    rows.forEach(function (x) { var k = keyFn(x); m[k] = (m[k] || 0) + 1; });
    return m;
  }

  function statusBarClass(status) {
    if (status === 'Active') return 'bar-fill--active';
    if (status === 'Strike Off') return 'bar-fill--strike';
    if (status === 'Under Liquidation') return 'bar-fill--liquidation';
    if (status === 'Amalgamated') return 'bar-fill--amalgamated';
    return '';
  }

  function capitalBucket(n) {
    if (n < 100000) return 'Under 1L';
    if (n < 1000000) return '1L to 10L';
    if (n < 10000000) return '10L to 1Cr';
    if (n < 100000000) return '1Cr to 10Cr';
    return '10Cr +';
  }

  // Horizontal bar list: [[label, value, extraClass?], ...]
  function barList(pairs) {
    var max = Math.max.apply(null, pairs.map(function (p) { return p[1]; }).concat([1]));
    return '<div class="bars">' + pairs.map(function (p) {
      var pct = Math.round((p[1] / max) * 100);
      return '<div class="bar-row">' +
        '<span class="bar-label" title="' + escapeHtml(p[0]) + '">' + escapeHtml(p[0]) + '</span>' +
        '<span class="bar-track"><span class="bar-fill ' + (p[2] || '') + '" style="width:' + pct + '%"></span></span>' +
        '<span class="bar-value">' + p[1] + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  // Vertical column chart for the years: [[year, value], ...]
  function columnChart(pairs) {
    var max = Math.max.apply(null, pairs.map(function (p) { return p[1]; }).concat([1]));
    return '<div class="columns">' + pairs.map(function (p) {
      var h = Math.round((p[1] / max) * 100);
      return '<div class="col" title="' + escapeHtml(p[0]) + ': ' + p[1] + '">' +
        '<span class="col-value">' + p[1] + '</span>' +
        '<span class="col-bar" style="height:' + h + '%"></span>' +
        '<span class="col-label">' + escapeHtml(String(p[0]).slice(2)) + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderInsights() {
    if (el.insightsPanel.hidden) return;
    var rows = lastResults.map(function (r) { return r.company; });
    el.insightsSub.textContent = 'Across the ' + rows.length + ' ' +
      plural(rows.length, 'company', 'companies') + ' currently shown.';

    // By status
    var byStatus = countBy(rows, function (c) { return c.status; });
    var statusOrder = STATUS_ORDER.filter(function (s) { return byStatus[s]; })
      .concat(Object.keys(byStatus).filter(function (s) { return STATUS_ORDER.indexOf(s) === -1; }));
    el.chartStatus.innerHTML = statusOrder.length
      ? barList(statusOrder.map(function (s) { return [s, byStatus[s], statusBarClass(s)]; }))
      : '<p class="chart-empty">No data</p>';

    // Top states
    var byState = countBy(rows, function (c) { return c.state; });
    var states = Object.keys(byState).sort(function (a, b) {
      return byState[b] - byState[a] || a.localeCompare(b);
    }).slice(0, 8);
    el.chartStates.innerHTML = states.length
      ? barList(states.map(function (s) { return [s, byState[s]]; }))
      : '<p class="chart-empty">No data</p>';

    // Incorporation year
    var byYear = countBy(rows, function (c) { return String(c.inc).slice(0, 4); });
    var years = Object.keys(byYear).sort();
    el.chartYears.innerHTML = years.length
      ? columnChart(years.map(function (y) { return [y, byYear[y]]; }))
      : '<p class="chart-empty">No data</p>';

    // Paid-up capital buckets
    var CAP_ORDER = ['Under 1L', '1L to 10L', '10L to 1Cr', '1Cr to 10Cr', '10Cr +'];
    var byCap = countBy(rows, function (c) { return capitalBucket(c.cap); });
    el.chartCapital.innerHTML = barList(CAP_ORDER.map(function (b) { return [b, byCap[b] || 0]; }));
  }

  // ---- Recent searches (kept on this device) --------------------------------
  var RECENT_KEY = 'filesure.recent';

  function loadRecent() {
    try {
      var v = JSON.parse(localStorage.getItem(RECENT_KEY));
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  function rememberSearch(q) {
    q = (q || '').trim();
    if (q.length < 2) return;
    var list = loadRecent().filter(function (x) { return String(x).toLowerCase() !== q.toLowerCase(); });
    list.unshift(q);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6))); } catch (e) { /* ignore */ }
    renderRecent();
  }

  function renderRecent() {
    var list = loadRecent();
    if (!list.length) { el.recent.hidden = true; el.recent.innerHTML = ''; return; }
    el.recent.hidden = false;
    el.recent.innerHTML = '<span class="recent-label">Recent:</span>' +
      list.map(function (q) {
        return '<button type="button" class="chip chip--recent" data-recent="' + escapeHtml(q) + '">' +
          escapeHtml(q) + '</button>';
      }).join('');
  }

  // ---- Keyboard navigation through results ----------------------------------
  var activeIndex = -1;

  function paintActive() {
    var cards = el.list.querySelectorAll('.company-card');
    for (var i = 0; i < cards.length; i++) {
      var on = i === activeIndex;
      cards[i].classList.toggle('is-active', on);
      if (on) cards[i].scrollIntoView({ block: 'nearest' });
    }
  }

  function moveActive(delta) {
    var n = lastResults.length;
    if (!n) return;
    if (activeIndex < 0) activeIndex = delta > 0 ? 0 : n - 1;
    else activeIndex = Math.max(0, Math.min(n - 1, activeIndex + delta));
    paintActive();
  }

  // ---- Events ---------------------------------------------------------------
  var debounceTimer;
  function onQueryInput() {
    state.query = el.q.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { render(); writeUrl(); }, 140);
  }

  el.q.addEventListener('input', onQueryInput);
  el.q.addEventListener('search', onQueryInput); // fires on the native clear (x)

  document.getElementById('searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearTimeout(debounceTimer);
    state.query = el.q.value;
    render();
    writeUrl();
    rememberSearch(state.query);
  });

  el.clearBtn.addEventListener('click', function () {
    el.q.value = '';
    state.query = '';
    render();
    writeUrl();
    el.q.focus();
  });

  el.stateFilter.addEventListener('change', function () {
    state.state = el.stateFilter.value;
    render();
    writeUrl();
  });

  el.statusFilter.addEventListener('click', function (e) {
    var btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.status = btn.getAttribute('data-status');
    render();
    writeUrl();
  });

  el.sortSelect.addEventListener('change', function () {
    state.sort = el.sortSelect.value;
    render();
    writeUrl();
  });

  el.examples.addEventListener('click', function (e) {
    var chip = e.target.closest('.chip');
    if (!chip) return;
    setQuery(chip.getAttribute('data-example'));
  });

  el.list.addEventListener('click', function (e) {
    var cin = e.target.closest('.cin');
    if (cin) {
      copyText(cin.getAttribute('data-cin'));
      toast('Company number copied');
      return;
    }
    var card = e.target.closest('.company-card');
    if (card) openDrawer(companyByCin(card.getAttribute('data-cin')));
  });

  // Detail drawer: close button, backdrop, copy CIN, jump to a similar company.
  el.drawerClose.addEventListener('click', closeDrawer);
  el.drawerBackdrop.addEventListener('click', closeDrawer);
  el.drawerBody.addEventListener('click', function (e) {
    var cin = e.target.closest('.cin');
    if (cin) {
      copyText(cin.getAttribute('data-cin'));
      toast('Company number copied');
      return;
    }
    var sim = e.target.closest('.similar-item');
    if (sim) openDrawer(companyByCin(sim.getAttribute('data-cin')));
  });

  // Insights panel.
  el.insightsToggle.addEventListener('click', function () {
    var willOpen = el.insightsPanel.hidden;
    el.insightsPanel.hidden = !willOpen;
    el.insightsToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    el.insightsToggle.classList.toggle('open', willOpen);
    if (willOpen) renderInsights();
  });

  var insightsNav = document.querySelector('.header-nav a[href="#insights"]');
  if (insightsNav) {
    insightsNav.addEventListener('click', function () {
      if (el.insightsPanel.hidden) el.insightsToggle.click();
    });
  }

  // Recent searches.
  el.recent.addEventListener('click', function (e) {
    var chip = e.target.closest('[data-recent]');
    if (chip) setQuery(chip.getAttribute('data-recent'));
  });

  el.empty.addEventListener('click', function (e) {
    var action = e.target.closest('[data-action]');
    if (action) {
      var a = action.getAttribute('data-action');
      if (a === 'clear-all') { clearAll(); }
      if (a === 'clear-filters') { state.state = ''; state.status = ''; render(); writeUrl(); }
      return;
    }
    var sug = e.target.closest('[data-suggest]');
    if (sug) { setQuery(sug.getAttribute('data-suggest')); }
  });

  el.downloadBtn.addEventListener('click', function () {
    downloadCsv(ALL, 'filesure-companies.csv');
    toast('Downloading all ' + ALL.length + ' companies');
  });

  el.exportBtn.addEventListener('click', function () {
    downloadCsv(lastResults.map(function (r) { return r.company; }), 'filesure-search-results.csv');
    toast('Downloading ' + lastResults.length + ' results');
  });

  // Keyboard: "/" or Ctrl/Cmd+K to search, arrows to move, Enter to open,
  // Escape to clear or close.
  document.addEventListener('keydown', function (e) {
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    var inField = /^(INPUT|SELECT|TEXTAREA)$/.test(tag);

    if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      el.q.focus();
      el.q.select();
      return;
    }
    if (e.key === '/' && !inField) { e.preventDefault(); el.q.focus(); return; }

    // When the profile drawer is open it owns the Escape key.
    if (!el.drawer.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); }
      return;
    }

    var onSearchBox = document.activeElement === el.q;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (inField && !onSearchBox) return; // let a <select> use its own arrows
      if (!lastResults.length) return;
      e.preventDefault();
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.key === 'Enter' && activeIndex >= 0 && (!inField || onSearchBox)) {
      var row = lastResults[activeIndex];
      if (row) { e.preventDefault(); openDrawer(row.company); }
      return;
    }
    if (e.key === 'Escape' && onSearchBox && el.q.value) {
      el.q.value = ''; state.query = ''; render(); writeUrl();
    }
  });

  function setQuery(text) {
    el.q.value = text;
    state.query = text;
    render();
    writeUrl();
    rememberSearch(text);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    el.q.focus();
  }

  function clearAll() {
    el.q.value = '';
    state.query = ''; state.state = ''; state.status = '';
    render();
    writeUrl();
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'absolute';
    t.style.left = '-9999px';
    document.body.appendChild(t);
    t.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    t.remove();
  }

  // ---- Go -------------------------------------------------------------------
  readUrl();
  renderRecent();
  render();

  // Offline support, when served over http(s) (not needed for file://).
  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline support is optional */ });
    });
  }
})();
