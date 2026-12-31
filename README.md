# FileSure — Company Search

A single search box over 600 Indian companies. It finds the right company even
when the name is typed the way a person remembers it, not the way it is
registered.

**Live page:** https://filesure-company-search-c4exubzpj.vercel.app
**Also live on GitHub Pages:** https://vedant1008-de.github.io/filesure-company-search/

---

## What it does

- **Search by name, former name, or company number (CIN)** — all three at once,
  from the same box.
- **Forgiving of spelling mistakes** — `Chandka Textile`, `Chandkia Textiles`
  and `Everlne Foods` all still land on the right company.
- **Enough detail to tell near-twins apart** — state, status, private vs public,
  incorporation date, paid-up capital and the exact company number, which you can
  click to copy.
- **Filter by state and status**, with live counts that update as you type.
- **Clear empty states** — when nothing matches it says so, explains what to try,
  and offers the closest companies it could find.
- **Download the list** — the full 600 as CSV, or just your filtered results.
- **Works on a phone** as well as a laptop, and every search is shareable: the
  query, filters and sort are kept in the URL.

## Advanced features

Beyond the core search, the app adds four capabilities.

### 1. A smarter search engine — [`js/search.js`](js/search.js)

- **Acronym search** — type the initials, e.g. `CTPL` finds *Chandika Textiles
  Private Limited*.
- **Phonetic matching** — `bharath` finds *bharat*, `werma` finds *verma*.
- **Word-root matching** — `traders`, `trading` and `trade` all resolve to the
  same company.
- These fallbacks run only *after* exact, prefix and edit-distance matching have
  failed, and are scored below them, so they add matches without ever out-ranking
  a genuine hit.

### 2. A profile for every company — [`js/app.js`](js/app.js)

Click any company name to open an accessible panel (`role="dialog"`,
focus-managed, `Esc` to close) with the full record, the rename history as a
timeline, and a short list of similar companies.

### 3. Directory insights

A dashboard of live charts — status split, top states, incorporation years and
paid-up-capital distribution — computed from whatever is currently on screen.

### 4. PWA + power UX

Installable ([`manifest.webmanifest`](manifest.webmanifest), [`sw.js`](sw.js),
[`icons/icon.svg`](icons/icon.svg)), works offline via a service worker, and was
built to be driven from the keyboard: `/` (or `Ctrl/Cmd+K`) to focus the search,
`↑`/`↓` to move and `Enter` to open. Recent searches are remembered locally.

## Try these

| Query | What it shows |
| --- | --- |
| `Chandika Textiles` | plain name search |
| `Chandka Textile` | a spelling mistake |
| `Everline Foods` | an **old name** — the company is now Quillon Agro India Private Limited |
| `U63241UP2023PTC100000` | a full company number |
| `100137` | just the last six digits of a company number |
| `CTPL` | an **acronym** — Chandika Textiles Private Limited |
| `Bharath Textiles` | a **phonetic** spelling of *Bharat* |
| `Bluepeak` + State = Kerala | name plus filter |

---

## How it is built

No framework, no build step, no server. Plain files the browser already
understands. That means it can be dropped on any static host and it will not
break when a dependency changes.

```
index.html             the page
css/styles.css         the design (mobile-first)
js/search.js           the search engine      <- all the matching logic, no DOM
js/app.js              the page behaviour     <- rendering, filters, CSV, URL,
                                                 drawer, insights, keyboard, PWA
data/companies.js      the 600 companies, shipped with the page
data/companies.csv     the same data as a plain CSV (the original source)
tests.html             a self-checking page for the search engine
manifest.webmanifest   the PWA manifest (name, theme, icon)
sw.js                  the service worker     <- offline caching
icons/icon.svg         the app icon
```

**The parts, connected.** `index.html` loads `companies.js` (a plain list of
objects) and then `search.js`, which turns that list into an index once. When you
type, `app.js` calls `Search.createEngine(...).search({ query, state, status, sort })`
and gets back a ranked list with the character ranges that matched, so the card
can highlight them.

Trace one example — typing `Everlne Foods`:

1. `app.js` reads the input and calls the engine (debounced, so it runs 140 ms
   after you stop typing).
2. `search.js` normalises the query to `everlne foods`, removes nothing (no legal
   words), and scores every company.
3. For each company it scores the **name**, the **former name** and the **company
   number** separately, and keeps the best. `Everlne` is one edit away from
   `Everline`, so the former name of *Quillon Agro India Private Limited* scores
   highest.
4. The result comes back with the matched character range `[0, 7]`, and `app.js`
   wraps it in `<mark>` so the highlight lands on `Everline` inside
   `Everline Foods Pvt Ltd`.
5. The card shows "Formerly Everline Foods Pvt Ltd" and a badge saying the match
   came from the former name.

**What could go wrong, and how I check it.** The risks are a wrong company ranked
first, a crash on odd input, or a slow page. `tests.html` scores the engine
directly: exact names, typos, transpositions, old names, company numbers, filters,
empty and very long input, plus two sweeps over all 600 companies (every company
must be found by its own name, and every former name must resolve). Open
`tests.html` in a browser to see them run. The full search over 600 companies
takes about 10 ms.

### The search, in one paragraph

Company names reuse a tiny vocabulary, so the engine never compares the whole
string. It normalises both sides, drops legal-form words (`Private`, `Limited`,
`Pvt`, `Ltd`) from the *query* so they cannot drown out the words that identify a
company, then scores word against word: exact match, then prefix, then
Levenshtein distance — with neighbour swaps counted as a single mistake, because
that is the most common typing error. Two things must both be good for a company
to rank highly: **recall** (the words you typed are all there) and **precision**
(few extra words). Without precision, `Chandika Textiles Private Limited` would
tie with `Chandika Textiles India Private Limited`. Company numbers are matched
exactly, by prefix, or by any substring, so the last six digits are enough.
Results under a threshold are shown as "did you mean" suggestions instead.

---

## Run it locally

It is plain static files, so just open `index.html` in a browser.

To serve it over HTTP (recommended, so the URL sync works):

```bash
npx serve .          # then open the printed http://localhost:3000
# or
python -m http.server 8080
```

## Deploy it

Any static host. Two minutes:

- **Vercel** — `vercel` in this folder, or drag the folder in at vercel.com. No
  settings needed.
- **Netlify** — drag the folder onto app.netlify.com/drop.
- **GitHub Pages** — push this folder, then Settings → Pages → Deploy from branch
  → `main` → `/root`.

## Data

`data/companies.csv` is the given list of 600 made-up companies. `data/companies.js`
is that same CSV converted to a JavaScript array so the page can load it with no
server and no request. It is regenerated with:

```powershell
$csv = Import-Csv .\data\companies.csv
$out = foreach ($r in $csv) { [ordered]@{
  cin = $r.company_number; name = $r.name; old = $r.old_name
  state = $r.state; inc = $r.incorporated; status = $r.status
  cap = [int]$r.paid_up_capital_inr } }
$json = $out | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText("$PWD\data\companies.js", "window.COMPANIES = $json;")
```

**This is demonstration data. None of these companies are real.**

## AI chats

Every AI conversation used for this task is saved in [`ai-chats/`](ai-chats/) as
Markdown, and linked from the submission.
