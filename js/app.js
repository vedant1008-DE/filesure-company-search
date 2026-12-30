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
    toast: document.getElementById('toast')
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
      '<li><article class="company-card">' +
        '<div class="card-main">' +
          '<h3 class="company-name">' + applyHighlight(c.name, r.nameRanges) + '</h3>' +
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

    renderFacets();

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
    if (!cin) return;
    var text = cin.getAttribute('data-cin');
    copyText(text);
    toast('Company number copied');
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

  // Keyboard: "/" focuses search, Escape clears.
  document.addEventListener('keydown', function (e) {
    var typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); el.q.focus(); }
    if (e.key === 'Escape' && document.activeElement === el.q && el.q.value) {
      el.q.value = ''; state.query = ''; render(); writeUrl();
    }
  });

  function setQuery(text) {
    el.q.value = text;
    state.query = text;
    render();
    writeUrl();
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
  render();
})();
