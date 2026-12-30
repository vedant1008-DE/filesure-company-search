/*
 * search.js - the company search engine.
 *
 * Pure logic only (no DOM, no globals beyond the `Search` namespace), so the
 * exact same code powers the page and the self-checking test page (tests.html).
 *
 * What it does, in one line: given a query + filters, rank 600 companies so the
 * one the user meant comes first - even when the spelling is wrong, when they
 * use an old name, or when they paste a company number.
 */
(function (global) {
  'use strict';

  // ---- Words that describe the legal form, not the distinct name --------------
  // "Chandika Textiles Private Limited" and "Chandika Textiles Limited" are the
  // same search to a human. Dropping these from the *query* stops them drowning
  // out the words that actually identify a company.
  var LEGAL_WORDS = {
    private: 1, limited: 1, pvt: 1, ltd: 1, llp: 1, limitedliabilitypartnership: 1,
    company: 1, co: 1, corporation: 1, corp: 1, incorporated: 1, inc: 1, opc: 1,
    and: 1, the: 1, of: 1
  };

  var MATCH_THRESHOLD = 0.7;  // per-token score needed to call it a match
  var INCLUDE_THRESHOLD = 0.46; // result score needed to appear in the list

  // ---- Small text helpers ----------------------------------------------------

  function normalize(str) {
    return String(str == null ? '' : str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function tokensOf(str) {
    var n = normalize(str);
    return n ? n.split(' ') : [];
  }

  // Tokenize while remembering where each token sits, so we can highlight later.
  function tokenizeWithOffsets(str) {
    var out = [];
    var re = /[A-Za-z0-9]+/g;
    var m;
    while ((m = re.exec(str)) !== null) {
      out.push({ text: m[0], lower: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  // ---- Edit distance (Optimal String Alignment / Damerau-Levenshtein) --------
  // Counts a swap of two neighbours as ONE mistake ("chandkia" -> "chandika"),
  // which is the single most common typo we see in company names.
  function editDistance(a, b) {
    var al = a.length, bl = b.length;
    if (al === 0) return bl;
    if (bl === 0) return al;

    var prev2 = new Array(bl + 1);
    var prev = new Array(bl + 1);
    var cur = new Array(bl + 1);
    var i, j;
    for (j = 0; j <= bl; j++) prev[j] = j;

    for (i = 1; i <= al; i++) {
      cur[0] = i;
      for (j = 1; j <= bl; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 &&
            a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
            a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          v = Math.min(v, prev2[j - 2] + 1);
        }
        cur[j] = v;
      }
      for (j = 0; j <= bl; j++) { prev2[j] = prev[j]; prev[j] = cur[j]; }
    }
    return prev[bl];
  }

  // Score how well one *query* token matches one *field* token. 0 = no, 1 = exact.
  function matchScore(q, f) {
    if (q === f) return 1;

    var ql = q.length, fl = f.length;

    // Very short query tokens are dangerous: one letter would match almost any
    // word, so a single letter must be exact (handled above) and two letters may
    // only be a prefix.
    if (ql === 1) return 0;
    if (ql === 2) return f.lastIndexOf(q, 0) === 0 ? (ql === fl ? 1 : 0.75) : 0;

    // The query word is the start of the field word: "chandik" -> "chandika".
    if (f.lastIndexOf(q, 0) === 0) return 0.88 + 0.12 * (ql / fl);
    // The field word is the start of the query word: "textiles" -> "textile".
    if (q.lastIndexOf(f, 0) === 0 && fl >= 3) return 0.84;
    // Query word appears inside the field word: "textile" in "polytextiles".
    if (ql >= 4 && f.indexOf(q) !== -1) return 0.8;

    // Otherwise fall back to fuzzy edit-distance matching.
    if (ql < 4) return 0;
    var maxLen = Math.max(ql, fl);
    var minLen = Math.min(ql, fl);
    if ((maxLen - minLen) / maxLen > 0.34) return 0; // too different in length to be worth it
    var sim = 1 - editDistance(q, f) / maxLen;
    return sim >= MATCH_THRESHOLD ? sim : 0;
  }

  // Score a whole query against one field ("name" or "old name").
  // Two things matter and both must be good:
  //   recall    - how well the words the user typed are covered (quality of each match)
  //   precision - how much of the field is explained by those words
  // Without precision, "Chandika Textiles Private Limited" would tie with
  // "Chandika Textiles India Private Limited" for the query of the first name.
  function scoreField(qTokens, fieldTokens) {
    if (!qTokens.length || !fieldTokens.length) return 0;

    var sum = 0, matchedQ = 0, qi, fi;
    var fMatched = new Array(fieldTokens.length);

    for (qi = 0; qi < qTokens.length; qi++) {
      var row = new Array(fieldTokens.length);
      var best = 0;
      for (fi = 0; fi < fieldTokens.length; fi++) {
        row[fi] = cachedMatchScore(qTokens[qi], fieldTokens[fi]);
        if (row[fi] > best) best = row[fi];
      }
      sum += best;
      if (best >= MATCH_THRESHOLD) {
        matchedQ++;
        for (fi = 0; fi < fieldTokens.length; fi++) {
          if (row[fi] >= best - 1e-9) fMatched[fi] = 1;
        }
      }
    }

    var recall = sum / qTokens.length;
    var coverage = matchedQ / qTokens.length;
    var matchedF = 0;
    for (fi = 0; fi < fieldTokens.length; fi++) if (fMatched[fi]) matchedF++;
    var precision = matchedF / fieldTokens.length;

    return recall * coverage * (0.6 + 0.4 * precision);
  }

  // How well the company number matches. Numbers have no spelling, so this is
  // exact / prefix / substring / (rarely) fuzzy.
  function cinScore(rawQuery, cin) {
    var q = normalize(rawQuery).replace(/ /g, '');
    var c = cin.toLowerCase();
    if (q.length < 3 || !/[0-9]/.test(q)) return 0; // must look like part of a number
    if (c === q) return 1;
    if (c.indexOf(q) === 0) return 0.8 + 0.2 * (q.length / c.length);
    if (c.indexOf(q) !== -1) return 0.75;
    if (q.length >= 8) {
      var sim = 1 - editDistance(q, c) / Math.max(q.length, c.length);
      if (sim >= 0.85) return sim;
    }
    return 0;
  }

  function isLegalWord(t) { return LEGAL_WORDS[t] === 1; }

  // matchScore is pure, and company names reuse a small vocabulary ("private",
  // "limited", "traders", "bluepeak"...). Caching the pair scores turns a
  // search from thousands of edit-distance calls into a handful.
  var pairCache = Object.create(null);
  var pairCacheSize = 0;
  function cachedMatchScore(q, f) {
    var key = q + '\u0001' + f;
    var v = pairCache[key];
    if (v !== undefined) return v;
    v = matchScore(q, f);
    pairCache[key] = v;
    if (++pairCacheSize > 400000) { pairCache = Object.create(null); pairCacheSize = 0; }
    return v;
  }

  // ---- Index + query ---------------------------------------------------------

  function build(companies) {
    var index = companies.map(function (c) {
      return {
        c: c,
        nameTokens: tokenizeWithOffsets(c.name),
        oldTokens: c.old ? tokenizeWithOffsets(c.old) : [],
        nameNorm: normalize(c.name),
        oldNorm: c.old ? normalize(c.old) : '',
        cin: c.cin
      };
    });
    return index;
  }

  function highlightRanges(tokenObjs, qTokens) {
    var ranges = [];
    for (var i = 0; i < tokenObjs.length; i++) {
      var t = tokenObjs[i];
      for (var j = 0; j < qTokens.length; j++) {
        if (cachedMatchScore(qTokens[j], t.lower) >= MATCH_THRESHOLD) {
          ranges.push([t.start, t.end]);
          break;
        }
      }
    }
    return ranges;
  }

  function phraseBonus(fieldNorm, queryNorm) {
    if (!queryNorm) return 0;
    var f = fieldNorm.replace(/ /g, '');
    var q = queryNorm.replace(/ /g, '');
    if (!q) return 0;
    if (f === q) return 0.25;
    if (f.indexOf(q) === 0) return 0.15;
    if (f.indexOf(q) !== -1) return 0.1;
    return 0;
  }

  function scoreOne(entry, p) {
    var nameStr = entry.nameTokens.map(function (t) { return t.lower; });
    var oldStr = entry.oldTokens.map(function (t) { return t.lower; });

    // Score twice: once on the "core" words the user typed (legal form words
    // removed, for recall) and once on everything (for precision). Take the best.
    var nameFull = scoreField(p.all, nameStr);
    var nameCore = p.coreSameAsAll ? nameFull : scoreField(p.core, nameStr);
    var sName = Math.max(nameCore, nameFull) + phraseBonus(entry.nameNorm, p.norm);

    var sOld = 0;
    if (entry.oldTokens.length) {
      var oldFull = scoreField(p.all, oldStr);
      var oldCore = p.coreSameAsAll ? oldFull : scoreField(p.core, oldStr);
      sOld = (Math.max(oldCore, oldFull) + phraseBonus(entry.oldNorm, p.norm)) * 0.97;
    }

    var sCin = cinScore(p.raw, entry.cin);

    var best = Math.max(sName, sOld, sCin);
    var field = 'name';
    if (sCin > 0 && sCin >= sName && sCin >= sOld) field = 'cin';
    else if (sOld > sName) field = 'old';

    return {
      company: entry.c,
      score: best,
      field: field,
      nameRanges: field === 'old' ? [] : highlightRanges(entry.nameTokens, p.all),
      oldRanges: field === 'old' ? highlightRanges(entry.oldTokens, p.all) : [],
      cinRanges: field === 'cin' ? cinRanges(p.raw, entry.cin) : []
    };
  }

  function cinRanges(rawQuery, cin) {
    var q = normalize(rawQuery).replace(/ /g, '');
    if (!q) return [];
    var idx = cin.toLowerCase().indexOf(q);
    if (idx === -1) return [];
    return [[idx, idx + q.length]];
  }

  function sortResults(results, sort) {
    var by = sort || 'relevance';
    return results.slice().sort(function (a, b) {
      if (by === 'relevance') {
        if (b.score !== a.score) return b.score - a.score;
        return a.company.name.localeCompare(b.company.name);
      }
      if (by === 'name') return a.company.name.localeCompare(b.company.name);
      if (by === 'newest') return b.company.inc.localeCompare(a.company.inc);
      if (by === 'oldest') return a.company.inc.localeCompare(b.company.inc);
      if (by === 'capital') return b.company.cap - a.company.cap;
      return 0;
    });
  }

  function createEngine(companies) {
    var index = build(companies);

    // Turn a raw query into the tokens we score with.
    // `all`  - every word typed
    // `core` - the same words with legal form words (Private, Limited, ...) removed,
    //          so "Chandika Textiles Private Ltd" still finds "Chandika Textiles".
    function parseQuery(query) {
      var raw = query == null ? '' : String(query);
      var all = tokensOf(raw);
      var core = all.filter(function (t) { return !isLegalWord(t); });
      var useCore = core.length ? core : all;
      return {
        all: all,
        core: useCore,
        coreSameAsAll: useCore.length === all.length, // skip a duplicate pass when nothing was removed
        norm: normalize(raw),
        raw: raw
      };
    }

    // Counts for the filter controls, based on the current query only (so the
    // numbers answer "how many matches if I also pick this state?").
    function facetCounts(query) {
      var p = parseQuery(query);
      var states = {}, statuses = {};
      index.forEach(function (entry) {
        var include = !p.all.length || scoreOne(entry, p).score >= INCLUDE_THRESHOLD;
        if (!include) return;
        states[entry.c.state] = (states[entry.c.state] || 0) + 1;
        statuses[entry.c.status] = (statuses[entry.c.status] || 0) + 1;
      });
      return { states: states, statuses: statuses };
    }

    function search(params) {
      params = params || {};
      var p = parseQuery(params.query || '');
      var hasQuery = p.all.length > 0;

      var scored = index.map(function (entry) { return scoreOne(entry, p); });

      // Apply filters.
      var filtered = scored.filter(function (r) {
        if (params.state && r.company.state !== params.state) return false;
        if (params.status && r.company.status !== params.status) return false;
        return true;
      });

      var results;
      if (hasQuery) {
        results = filtered.filter(function (r) { return r.score >= INCLUDE_THRESHOLD; });
      } else {
        // No query: it's a browsable directory, so show everything.
        results = filtered.map(function (r) {
          return { company: r.company, score: 0, field: null, nameRanges: [], oldRanges: [], cinRanges: [] };
        });
      }

      var total = results.length;
      var sortBy = hasQuery
        ? (params.sort || 'relevance')
        : (params.sort && params.sort !== 'relevance' ? params.sort : 'name');
      results = sortResults(results, sortBy);

      // Closest-but-not-quite matches, used to suggest alternatives on no-match.
      var nearMisses = [];
      if (hasQuery && total === 0) {
        nearMisses = filtered
          .filter(function (r) { return r.score >= 0.22; })
          .sort(function (a, b) { return b.score - a.score; })
          .slice(0, 4)
          .map(function (r) { return { company: r.company, score: r.score, field: r.field }; });
      }

      return { results: results, total: total, query: p.raw, nearMisses: nearMisses };
    }

    function all() {
      return index.map(function (e) { return e.c; });
    }

    return { search: search, all: all, facetCounts: facetCounts, index: index };
  }

  global.Search = {
    createEngine: createEngine,
    // exposed for the test page
    normalize: normalize,
    tokensOf: tokensOf,
    matchScore: matchScore,
    editDistance: editDistance,
    scoreField: scoreField,
    cinScore: cinScore,
    INCLUDE_THRESHOLD: INCLUDE_THRESHOLD,
    MATCH_THRESHOLD: MATCH_THRESHOLD
  };
})(typeof window !== 'undefined' ? window : this);
