/* Big Problems dashboard: one module, no dependencies. Reads data.json built by scripts/build.py. */
(() => {
  'use strict';

  // ---------- vocab ----------
  const STATUS = [
    ['open', 'Open', 'No accepted solution. Partial progress may exist.'],
    ['claimed', 'Claimed', 'Someone has publicly claimed a solution, record or counterexample that the field or prize body has not yet accepted.'],
    ['under_review', 'Under review', 'A claim is being checked by someone other than its authors: journal refereeing, a prize committee, or an independent formal verification. A formalization supplied by the claimants alone leaves an entry at claimed.'],
    ['partially_resolved', 'Partly resolved', 'Major special cases or one direction are settled; the full statement remains open.'],
    ['resolved', 'Resolved', 'A solution has been accepted by the field or the prize body.'],
    ['prize_closed', 'Prize closed', 'The prize has ended, been withdrawn or been awarded with no open successor.'],
    ['refuted', 'Refuted', 'The conjecture was shown false, or a prominent claim was shown wrong.'],
  ];
  const STATUS_LABEL = Object.fromEntries(STATUS.map(([k, l]) => [k, l]));
  const STATUS_TIP = Object.fromEntries(STATUS.map(([k, , t]) => [k, t]));
  const KIND = {
    problem: 'A named open question.',
    conjecture: 'A statement believed true (or false) but not proven.',
    prize: 'An inducement prize whose target is a measurable achievement rather than one named problem (e.g. the Hutter Prize).',
    challenge: 'A competition or grand challenge with a defined goal and judging, often time-limited (e.g. XPRIZE).',
    benchmark: 'A shared test set used to measure progress, without a prize for a single result.',
  };
  const DOMAIN = {
    'mathematics': 'Mathematics', 'computer-science': 'Computer science', 'physics': 'Physics',
    'chemistry-materials': 'Chemistry & materials', 'biology-medicine': 'Biology & medicine',
    'earth-climate-energy': 'Earth, climate & energy', 'ai-ml': 'AI & machine learning',
    'astronomy-space': 'Astronomy & space', 'humanities-decipherment': 'Humanities & decipherment',
    'economics-social': 'Economics & social science', 'philosophy': 'Philosophy',
    'engineering-technology': 'Engineering & technology',
  };
  const AI_LABEL = { none: '—', assisted: 'AI-assisted', primary: 'AI-led' };

  // ---------- helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
  const fmtUSD = v => v == null ? '' : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`
    : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${v}`;
  const fmtMoney = (p, v) => `${p.currency && p.currency !== 'USD' ? p.currency + ' ' : '$'}${Number(v).toLocaleString('en')}`;
  const fmtPaid = p => p.amount_paid == null ? '' : (p.amount_paid === 0 ? ' (none paid)' : ` (paid ${fmtMoney(p, p.amount_paid)})`);
  const fmtAmt = p => p.amount == null ? (p.amount_paid ? `Paid ${fmtMoney(p, p.amount_paid)}` : '') : fmtMoney(p, p.amount) + fmtPaid(p);
  const statusPill = s => `<span class="pill" data-tip="${esc(STATUS_TIP[s])}"><span class="mark s-${s}"></span>${esc(STATUS_LABEL[s] || s)}</span>`;
  const latestEvent = e => (e.events || []).reduce((m, ev) => (!m || ev.date > m.date ? ev : m), null);
  const dom = d => DOMAIN[d] || d;
  const cap = s => s ? String(s)[0].toUpperCase() + String(s).slice(1) : '';
  // Same thresholds as scripts/refresh.py: claims move fastest, so they go stale sooner.
  const staleLimit = e => ['claimed', 'under_review'].includes(e.status) ? 30 : 90;
  const ageDays = e => Math.max(0, Math.floor((Date.now() - Date.parse(e.last_verified)) / 864e5));
  const verifiedPill = e => {
    const a = ageDays(e), stale = a > staleLimit(e);
    return `<span class="verified${stale ? ' stale' : ''}" data-tip="Last verified ${esc(e.last_verified)}. ${stale
      ? `Past the ${staleLimit(e)}-day re-check interval for this status, so the status may have moved.`
      : `Entries with this status are re-checked every ${staleLimit(e)} days.`}">${stale ? '⚠ ' : ''}Verified ${
      a === 0 ? 'today' : a === 1 ? 'yesterday' : `${a} days ago`}</span>`;
  };
  const issueUrl = (tpl, e) => !DATA?.repo ? '#' : `${DATA.repo}/issues/new?template=${tpl}` +
    (e ? `&title=${encodeURIComponent('Correction: ' + e.title)}&entry=${encodeURIComponent(e.id)}` : '');

  let DATA = null;
  const byId = new Map();

  // ---------- bookmarks (this browser only; export/import to move them) ----------
  const BM_KEY = 'bigproblems-bookmarks';
  let BM = new Map();                                   // id -> ISO date bookmarked
  try {
    const raw = JSON.parse(localStorage.getItem(BM_KEY) || '{}');
    BM = new Map(Array.isArray(raw) ? raw.map(id => [id, '']) : Object.entries(raw));
  } catch (_) {}
  const bmListeners = [];
  function saveBM() {
    try { localStorage.setItem(BM_KEY, JSON.stringify(Object.fromEntries(BM))); } catch (_) {}
    const n = [...BM.keys()].filter(id => !DATA || byId.has(id)).length;
    $('#bm-count').textContent = n ? ` (${n})` : '';
    bmListeners.forEach(f => f());
  }
  function toggleBM(id) {
    if (BM.has(id)) BM.delete(id); else BM.set(id, new Date().toISOString().slice(0, 10));
    document.querySelectorAll(`[data-star="${CSS.escape(id)}"]`).forEach(b => {
      const on = BM.has(id); b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
      b.setAttribute('aria-pressed', on); b.dataset.tip = on ? 'Remove bookmark' : 'Bookmark this entry';
    });
    saveBM();
  }
  const star = id => {
    const on = BM.has(id);
    return `<button class="star${on ? ' on' : ''}" data-star="${esc(id)}" aria-pressed="${on}" aria-label="Bookmark"
      data-tip="${on ? 'Remove bookmark' : 'Bookmark this entry'}">${on ? '★' : '☆'}</button>`;
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-star]');
    if (b) { e.preventDefault(); e.stopPropagation(); toggleBM(b.dataset.star); }
  }, true);   // capture: runs before row/drawer handlers, so a star click never opens the entry

  // ---------- tooltip ----------
  const tip = $('#tip');
  document.addEventListener('mouseover', e => {
    const t = e.target.closest('[data-tip]');
    if (!t || !t.dataset.tip) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip; tip.hidden = false;
    const r = t.getBoundingClientRect();
    const x = Math.min(r.left, innerWidth - tip.offsetWidth - 8);
    const y = r.bottom + 6 + tip.offsetHeight > innerHeight ? r.top - tip.offsetHeight - 6 : r.bottom + 6;
    tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${y}px`;
  });

  // ---------- theme ----------
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('bigproblems-theme', t); } catch (_) {}
    $('.theme-toggle-label').textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
  }
  $('#theme-toggle').addEventListener('click', () =>
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
  applyTheme(document.documentElement.getAttribute('data-theme') || 'light');

  // ---------- tabs ----------
  const inits = {}; const done = new Set();
  function switchTab(id) {
    if (!document.querySelector(`[data-panel="${id}"]`)) id = 'overview';
    document.querySelectorAll('.panel-tab').forEach(p => p.classList.toggle('active', p.dataset.panel === id));
    document.querySelectorAll('button[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    if (!done.has(id) && inits[id]) { done.add(id); inits[id](); }
    window.scrollTo(0, 0);
  }
  function route() {
    const [tab, entry] = (location.hash.slice(1) || 'overview').split(':');
    switchTab(tab);
    if (entry) openEntry(decodeURIComponent(entry), false); else closeDrawer(false);
  }
  document.querySelectorAll('button[data-tab]').forEach(b => b.addEventListener('click', () => { location.hash = b.dataset.tab; }));
  window.addEventListener('hashchange', route);

  // ---------- drawer ----------
  function openEntry(id, push = true) {
    const e = byId.get(id); if (!e) return;
    if (push) { const tab = (location.hash.slice(1) || 'overview').split(':')[0]; location.hash = `${tab}:${encodeURIComponent(id)}`; return; }
    const p = e.prize;
    const evs = [...(e.events || [])].sort((a, b) => b.date.localeCompare(a.date));
    $('#drawer-body').innerHTML = `
      <h2>${star(e.id)} ${esc(e.title)}</h2>
      ${e.aliases?.length ? `<div class="hint">Also: ${e.aliases.map(esc).join(' · ')}</div>` : ''}
      <div class="meta">${statusPill(e.status)}<span>${esc(dom(e.domain))}${e.subdomain ? ' · ' + esc(e.subdomain) : ''}</span>
        <span data-tip="${esc(KIND[e.kind])}" class="dotted">${esc(cap(e.kind))}</span>
        ${e.posed_by || e.year_posed ? `<span>Posed ${esc(e.posed_by || '')}${e.year_posed ? ' (' + e.year_posed + ')' : ''}</span>` : ''}
        ${e.ai_involvement && e.ai_involvement !== 'none' ? `<span class="ai">${AI_LABEL[e.ai_involvement]}</span>` : ''}
        ${verifiedPill(e)}</div>
      <p>${esc(e.summary)}</p>
      ${e.why_it_matters ? `<h3>Why it matters</h3><p>${esc(e.why_it_matters)}</p>` : ''}
      ${p ? `<h3>Prize</h3><div class="prizebox"><div class="amt">${fmtAmt(p) || 'Amount not stated'}
          ${p.usd_approx && p.currency !== 'USD' ? `<span class="hint"> ≈ ${fmtUSD(p.usd_approx)}</span>` : ''}</div>
          <div>${esc(p.sponsor || '')} · ${p.active ? 'active' : 'not active'}${p.deadline ? ' · deadline ' + esc(p.deadline) : ''}</div>
          ${p.conditions ? `<div class="hint">${esc(p.conditions)}</div>` : ''}
          ${p.url ? `<div><a href="${esc(safeUrl(p.url))}" target="_blank" rel="noopener">Prize rules</a></div>` : ''}</div>` : ''}
      ${evs.length ? `<h3>Events</h3><ul class="timeline">${evs.map(ev => `<li><span class="date">${esc(ev.date)}</span>
          <span class="kind ${esc(ev.kind)}">${esc(ev.kind)}${ev.ai_involved ? ' · AI' : ''}</span>
          <span class="body">${ev.who ? `<b>${esc(ev.who)}</b>: ` : ''}${esc(ev.note)}
          ${ev.url ? ` <a href="${esc(safeUrl(ev.url))}" target="_blank" rel="noopener">source</a>` : ''}</span></li>`).join('')}</ul>` : ''}
      ${e.confidence ? `<h3>Confidence</h3><div class="conf">${esc(e.confidence)}</div>` : ''}
      <h3>Links</h3><ul>${e.links.map(l => `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join('')}</ul>
      ${e.in_catalogs?.length ? `<h3>Listed in</h3><div>${e.in_catalogs.map(c => {
          const cat = DATA.catalogs.find(x => x.id === c);
          return cat ? `<a href="${esc(safeUrl(cat.url))}" target="_blank" rel="noopener" class="tag">${esc(cat.name)}</a>` : `<span class="tag">${esc(c)}</span>`;
        }).join(' ')}</div>` : ''}
      ${e.tags?.length ? `<h3>Tags</h3><div>${e.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <h3>Record</h3><div class="hint">Last verified ${esc(e.last_verified)} · id <code>${esc(e.id)}</code>${DATA.repo ? `
        · <a href="${esc(issueUrl('correction.yml', e))}" target="_blank" rel="noopener">Report a correction</a>
        · <a href="${esc(`${DATA.repo}/blob/main/data/problems/${e._file}`)}" target="_blank" rel="noopener">source file</a>` : ''}</div>`;
    $('#drawer').hidden = false; $('#scrim').hidden = false; $('#drawer').scrollTop = 0;
  }
  function closeDrawer(push = true) {
    $('#drawer').hidden = true; $('#scrim').hidden = true;
    if (push && location.hash.includes(':')) location.hash = location.hash.split(':')[0];
  }
  $('#drawer-close').addEventListener('click', () => closeDrawer());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#drawer').hidden) closeDrawer(); });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-open]');
    if (a) { e.preventDefault(); openEntry(a.dataset.open); }
  });
  // Click outside the panel closes it. Clicks on another entry (row or title) switch to that entry instead,
  // and a press that started inside the panel (e.g. selecting text, then releasing outside) does not count.
  let downInDrawer = false;
  document.addEventListener('pointerdown', e => { downInDrawer = !!e.target.closest('#drawer'); }, true);
  document.addEventListener('click', e => {
    if ($('#drawer').hidden || downInDrawer) return;
    if (e.target.closest('#drawer, [data-open], #pr-table tr[data-id], #pz-table tr[data-id], #tip')) return;
    closeDrawer();
  });

  // ---------- table with column-header filters ----------
  function makeTable(el, cols, rows, { metaEl, clearBtn, onRow, defaultSort, noun = 'rows' }) {
    const state = { sort: defaultSort || { key: cols[0].key, dir: 'asc' }, filters: {} };
    let timer = null;
    const val = (c, r) => c.get ? c.get(r) : r[c.key];

    function filterControl(c) {
      if (c.filter === false) return '';
      if (c.filter === 'contains') return `<input data-f="${c.key}" placeholder="contains…" value="${esc(state.filters[c.key] || '')}">`;
      let opts;
      if (c.filter?.tiers) opts = c.filter.tiers.map(t => [t.id, t.label]);
      else {
        const counts = new Map();
        rows.forEach(r => { const vs = c.setValues ? c.setValues(r) : [val(c, r)]; vs.forEach(v => { if (v != null && v !== '') counts.set(v, (counts.get(v) || 0) + 1); }); });
        opts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => [v, `${c.fmt ? c.fmt(v) : v} (${n})`]);
      }
      const cur = state.filters[c.key] || '';
      return `<select data-f="${c.key}" class="${cur ? 'on' : ''}"><option value="">all</option>${opts.map(([v, l]) =>
        `<option value="${esc(v)}"${String(v) === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    }
    function passes(r) {
      return cols.every(c => {
        const f = state.filters[c.key]; if (!f) return true;
        if (c.filter === 'contains') {
          const hay = (c.search ? c.search(r) : String(val(c, r) ?? '')).toLowerCase();
          return f.toLowerCase().split(/[\s,]+/).filter(Boolean).some(t => hay.includes(t));
        }
        if (c.filter?.tiers) return c.filter.tiers.find(t => t.id === f)?.test(r) ?? true;
        const vs = c.setValues ? c.setValues(r) : [val(c, r)];
        return vs.map(String).includes(f);
      });
    }
    function sorted() {
      const c = cols.find(x => x.key === state.sort.key);
      const out = rows.filter(passes);
      out.sort((a, b) => {
        const va = val(c, a), vb = val(c, b);
        if (va == null || va === '') return 1; if (vb == null || vb === '') return -1;
        const cmp = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return state.sort.dir === 'asc' ? cmp : -cmp;
      });
      return out;
    }
    function renderHead() {
      el.innerHTML = `<thead><tr>${cols.map(c => `<th data-col="${c.key}"${c.cls === 'num' ? ' class="num"' : ''}${c.tip ? ` data-tip="${esc(c.tip)}"` : ''}>${esc(c.label)}${
        state.sort.key === c.key ? `<span class="arrow">${state.sort.dir === 'asc' ? '▲' : '▼'}</span>` : ''}</th>`).join('')}</tr>
        <tr class="frow">${cols.map(c => `<td>${filterControl(c)}</td>`).join('')}</tr></thead><tbody></tbody>`;
      el.querySelectorAll('th[data-col]').forEach(th => th.addEventListener('click', () => {
        const k = th.dataset.col, c = cols.find(x => x.key === k);
        if (state.sort.key === k) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        else state.sort = { key: k, dir: c.firstDir || 'asc' };
        renderHead(); renderBody();
      }));
      el.querySelectorAll('[data-f]').forEach(inp => {
        ['click', 'mousedown', 'keydown'].forEach(ev => inp.addEventListener(ev, e => e.stopPropagation()));
        inp.addEventListener(inp.tagName === 'INPUT' ? 'input' : 'change', () => {
          state.filters[inp.dataset.f] = inp.value;           // set synchronously
          inp.classList.toggle('on', !!inp.value);
          clearTimeout(timer); timer = setTimeout(renderBody, inp.tagName === 'INPUT' ? 150 : 0);  // only render debounced
        });
      });
    }
    function renderBody() {
      const out = sorted();
      el.querySelector('tbody').innerHTML = out.map(r => `<tr data-id="${esc(r.id)}">${cols.map(c =>
        `<td class="${c.cls || ''}">${c.render ? c.render(r) : esc(val(c, r) ?? '')}</td>`).join('')}</tr>`).join('')
        || `<tr><td colspan="${cols.length}" class="hint">No ${noun} match these filters.</td></tr>`;
      const nf = Object.values(state.filters).filter(Boolean).length;
      metaEl.textContent = `${out.length} ${noun}${nf ? ` (of ${rows.length}; ${nf} column filter${nf > 1 ? 's' : ''})` : ''}`;
      if (onRow) el.querySelectorAll('tbody tr[data-id]').forEach(tr => tr.addEventListener('click', ev => {
        if (ev.target.closest('a')) return; onRow(tr.dataset.id);
      }));
    }
    clearBtn?.addEventListener('click', () => { state.filters = {}; renderHead(); renderBody(); });
    renderHead(); renderBody();
    // A bookmark change only reorders or hides rows when the ★ column is filtered or sorted on.
    bmListeners.push(() => { if (state.filters.bm || state.sort.key === 'bm') renderBody(); });
    return { setFilter(k, v) { state.filters[k] = v; renderHead(); renderBody(); } };
  }

  // ---------- column sets ----------
  const colStar = { key: 'bm', label: '★', tip: 'Bookmark. Click a star to add or remove; bookmarks are saved in this browser.',
    get: e => BM.has(e.id) ? 1 : 0, firstDir: 'desc', cls: 'starcell', render: e => star(e.id),
    filter: { tiers: [{ id: 'yes', label: '★ only', test: e => BM.has(e.id) }, { id: 'no', label: 'not ★', test: e => !BM.has(e.id) }] } };
  const prizeUSD = e => e.prize?.usd_approx ?? (e.prize?.currency === 'USD' ? e.prize?.amount : null) ?? null;
  const latestDate = e => latestEvent(e)?.date || '';
  const colTitle = { key: 'title', label: 'Title', tip: 'Problem, prize or challenge. The filter searches title, aliases, summary and tags.',
    filter: 'contains', search: e => [e.title, ...(e.aliases || []), e.summary, ...(e.tags || [])].join(' '),
    render: e => `<b>${esc(e.title)}</b><span class="sub">${esc(e.subdomain || '')}</span>`, cls: 'title' };
  const colDomain = { key: 'domain', label: 'Field', tip: 'Top-level field. Cross-field entries sit in the field where they are usually posed.',
    fmt: dom, render: e => esc(dom(e.domain)) };
  const colKind = { key: 'kind', label: 'Kind', tip: 'Problem · conjecture · prize · challenge · benchmark (see About).',
    fmt: cap, render: e => esc(cap(e.kind)) };
  const colStatus = { key: 'status', label: 'Status', tip: 'Current status as of the last verification date. Hover a status for its meaning.',
    fmt: s => STATUS_LABEL[s] || s, render: e => statusPill(e.status),
    get: e => STATUS.findIndex(s => s[0] === e.status), setValues: e => [e.status] };
  const prizeTiers = [
    { id: 'any', label: 'has a prize', test: e => !!e.prize },
    { id: 'active', label: 'active prize', test: e => !!e.prize?.active },
    { id: '1m', label: 'active ≥ $1M', test: e => e.prize?.active && prizeUSD(e) >= 1e6 },
    { id: '100k', label: 'active ≥ $100k', test: e => e.prize?.active && prizeUSD(e) >= 1e5 },
    { id: 'none', label: 'no prize', test: e => !e.prize },
  ];
  const colPrize = { key: 'prize', label: 'Prize (≈USD)', tip: 'Headline prize value converted to approximate US dollars. Struck-through = no longer active.',
    get: prizeUSD, firstDir: 'desc', cls: 'num', filter: { tiers: prizeTiers },
    render: e => e.prize ? (prizeUSD(e) != null ? (e.prize.active ? fmtUSD(prizeUSD(e)) : `<s>${fmtUSD(prizeUSD(e))}</s>`) : (e.prize.active ? 'Yes' : '<s>Yes</s>')) : '' };
  const colAI = { key: 'ai_involvement', label: 'AI', tip: 'Whether AI systems materially contributed to a claim or result recorded in the events.',
    get: e => e.ai_involvement || 'none', fmt: v => AI_LABEL[v] === '—' ? 'none' : AI_LABEL[v],
    render: e => e.ai_involvement && e.ai_involvement !== 'none' ? `<span class="ai">${AI_LABEL[e.ai_involvement]}</span>` : '' };
  const colLatest = { key: 'latest', label: 'Latest event', tip: 'Date of the most recent recorded event (claim, record, award…).', get: latestDate,
    firstDir: 'desc', cls: 'num', filter: { tiers: [
      { id: '2026', label: '2026', test: e => latestDate(e).startsWith('2026') },
      { id: '2025+', label: '2025 or later', test: e => latestDate(e) >= '2025' },
      { id: '2020+', label: '2020 or later', test: e => latestDate(e) >= '2020' },
      { id: 'none', label: 'no events', test: e => !latestDate(e) }] } };
  const colYear = { key: 'year_posed', label: 'Posed', tip: 'Year the problem was posed or the prize launched.', cls: 'num',
    filter: { tiers: [
      { id: 'pre1900', label: 'before 1900', test: e => e.year_posed && e.year_posed < 1900 },
      { id: '1900', label: '1900–1999', test: e => e.year_posed >= 1900 && e.year_posed < 2000 },
      { id: '2000', label: '2000 or later', test: e => e.year_posed >= 2000 }] } };

  // ---------- tabs ----------
  inits.overview = () => {
    const E = DATA.entries;
    const active = E.filter(e => e.prize?.active);
    const pot = active.reduce((s, e) => s + (prizeUSD(e) || 0), 0);
    const claimed = E.filter(e => ['claimed', 'under_review'].includes(e.status))
      .sort((a, b) => (prizeUSD(b) || 0) - (prizeUSD(a) || 0) || latestDate(b).localeCompare(latestDate(a)));
    const recent = E.filter(e => latestDate(e) >= '2026');
    const aiN = E.filter(e => e.ai_involvement && e.ai_involvement !== 'none').length;
    $('#ov-stats').innerHTML = [
      [E.length, 'entries'],
      [E.filter(e => e.status === 'open').length, 'open'], [claimed.length, 'claimed / under review'],
      [active.length, 'active prizes'], [fmtUSD(pot), 'active prize money'], [DATA.catalogs.length, 'linked catalogs'],
    ].map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');

    $('#ov-bottom').innerHTML = `<b>Bottom line:</b> ${claimed.length} entries have an unaccepted claim or a claim under review, including
      ${claimed.slice(0, 3).map(e => `<a href="#" data-open="${esc(e.id)}">${esc(e.title)}</a>`).join(', ')}.
      ${recent.length} entries saw a recorded development in 2026, ${aiN} of them with AI involvement in a claim or result.
      ${active.length} prizes worth about ${fmtUSD(pot)} remain open.`;

    // domain × status stacked bars
    const doms = [...new Set(E.map(e => e.domain))].map(d => {
      const counts = Object.fromEntries(STATUS.map(([s]) => [s, E.filter(e => e.domain === d && e.status === s).length]));
      return { d, counts, n: E.filter(e => e.domain === d).length };
    }).sort((a, b) => b.n - a.n);
    const maxN = Math.max(...doms.map(x => x.n));
    const used = STATUS.filter(([s]) => E.some(e => e.status === s));
    $('#ov-legend').innerHTML = used.map(([s, l]) => `<span><span class="sw" style="background:var(--s-${s})"></span>${l}</span>`).join('');
    $('#ov-domain-chart').innerHTML = doms.map(x => `<span class="lab" data-dom="${x.d}">${esc(dom(x.d))}</span>
      <span class="barcell"><span class="track" style="--w:${(x.n / maxN).toFixed(3)}">${used.filter(([s]) => x.counts[s]).map(([s, l]) =>
        `<span class="seg" style="flex:${x.counts[s]};background:var(--s-${s})" data-tip="${esc(dom(x.d))} · ${l}: ${x.counts[s]}"></span>`).join('')}</span>
      <span class="num">${x.n}</span></span>`).join('');
    const top = doms[0];
    if (top) $('#ov-dom-read').textContent = `${dom(top.d)} has the most entries (${top.n}); ${top.counts.open} of them are open and ${top.counts.claimed + top.counts.under_review} carry an unaccepted claim. Click a field name to open it in the catalog.`;

    const pd = [...new Set(active.map(e => e.domain))].map(d => ({ d, v: active.filter(e => e.domain === d).reduce((s, e) => s + (prizeUSD(e) || 0), 0),
      n: active.filter(e => e.domain === d).length })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    const maxV = Math.max(...pd.map(x => x.v), 1);
    $('#ov-prize-chart').innerHTML = pd.map(x => `<span class="lab" data-dom="${x.d}">${esc(dom(x.d))}</span>
      <span class="barcell"><span class="track" style="--w:${(x.v / maxV).toFixed(3)}"><span class="seg bar" style="flex:1"
        data-tip="${esc(dom(x.d))}: ${fmtUSD(x.v)} across ${x.n} active prize${x.n > 1 ? 's' : ''}"></span></span>
      <span class="num">${fmtUSD(x.v)}</span></span>`).join('') || '<span class="hint">No active prizes yet.</span>';
    document.querySelectorAll('#p-overview .lab[data-dom]').forEach(l => l.addEventListener('click', () => {
      pendingDomain = l.dataset.dom; problemsTable?.setFilter('domain', pendingDomain); location.hash = 'problems';
    }));

    $('#ov-latest').innerHTML = allEvents().slice(0, 10).map(eventLi).join('');
    drawAiChart();
  };

  // ---------- claims per month by AI involvement (stacked columns, inline SVG) ----------
  const AI_SERIES = [['none', 'No AI'], ['assisted', 'AI-assisted'], ['primary', 'AI-led']];   // bottom to top
  let aiChartW = 0, aiTimer = null;
  window.addEventListener('resize', () => { clearTimeout(aiTimer); aiTimer = setTimeout(() => {
    const w = $('#ov-ai-chart').clientWidth; if (DATA && w && Math.round(w) !== aiChartW) drawAiChart();
  }, 150); });
  function drawAiChart() {
    const START = '2024-01', MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const evs = DATA.entries.flatMap(e => (e.events || [])
      .filter(ev => ['claim', 'preprint', 'formalized'].includes(ev.kind) && ev.date.length >= 7 && ev.date >= START)
      .map(ev => ({ m: ev.date.slice(0, 7), ai: !ev.ai_involved ? 'none' : e.ai_involvement === 'primary' ? 'primary' : 'assisted' })));
    const last = evs.map(x => x.m).sort().pop();
    if (!last) { $('#ov-ai-chart').innerHTML = '<span class="hint">No dated claims yet.</span>'; return; }
    const months = [];
    for (let y = 2024, m = 1; `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
    const rows = months.map(m => { const r = { m, none: 0, assisted: 0, primary: 0 }; return r; });
    const idx = Object.fromEntries(months.map((m, i) => [m, i]));
    evs.forEach(x => { rows[idx[x.m]][x.ai]++; });
    rows.forEach(r => { r.n = r.none + r.assisted + r.primary; });
    const label = m => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;

    const W = Math.max(280, Math.round($('#ov-ai-chart').clientWidth)), H = W < 500 ? 200 : 260;
    aiChartW = W;
    const L = 30, R = 4, T = 18, B = 34, pw = W - L - R, ph = H - T - B;
    const max = Math.max(...rows.map(r => r.n)), step = max <= 10 ? 2 : max <= 25 ? 5 : 10, top = Math.ceil(max / step) * step;
    const band = pw / rows.length, bw = Math.max(3, Math.min(24, band - (band < 12 ? 2 : 4))), y = v => T + ph - ph * v / top;
    const every = band >= 22 ? 3 : band >= 11 ? 6 : 12;       // month labels thin out as the columns narrow
    let g = '';
    for (let v = 0; v <= top; v += step) g += `<line class="grid${v ? '' : ' base'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    const peak = rows.reduce((a, b) => (b.n > a.n ? b : a));
    rows.forEach((r, i) => {
      const cx = L + band * i + band / 2, x = cx - bw / 2;
      if (r.m.endsWith('-01')) g += `<text class="ax yr" x="${cx}" y="${H - 6}" text-anchor="middle">${r.m.slice(0, 4)}</text>`;
      if ((+r.m.slice(5) - 1) % every === 0) g += `<text class="ax" x="${cx}" y="${H - 20}" text-anchor="middle">${MON[+r.m.slice(5) - 1]}</text>`;
      let acc = 0; const present = AI_SERIES.filter(([k]) => r[k]);
      present.forEach(([k], j) => {
        const y0 = y(acc), y1 = y(acc + r[k]); acc += r[k];
        const isTop = j === present.length - 1, gap = isTop ? 0 : 2, h = Math.max(1, y0 - y1 - gap), rr = Math.min(4, h, bw / 2);
        // square at the baseline side, rounded only at the free end of the column
        g += isTop ? `<path class="ai-${k}" d="M${x},${y0}V${y0 - h + rr}q0,${-rr} ${rr},${-rr}h${bw - 2 * rr}q${rr},0 ${rr},${rr}V${y0}z"/>`
          : `<rect class="ai-${k}" x="${x}" y="${y0 - h}" width="${bw}" height="${h}"/>`;
      });
      if (r === peak) g += `<text class="ax val" x="${cx}" y="${y(r.n) - 5}" text-anchor="middle">${r.n}</text>`;
      g += `<rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${ph}" data-tip="${esc(
        `${label(r.m)}: ${r.n} claim${r.n === 1 ? '' : 's'}` + (r.n ? ' (' + AI_SERIES.filter(([k]) => r[k]).reverse().map(([k, l]) => `${l} ${r[k]}`).join(', ') + ')' : ''))}"/>`;
    });
    $('#ov-ai-chart').innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stacked columns: recorded claims per month since January 2024 by AI involvement. The table below holds the same numbers.">${g}</svg>`;
    $('#ov-ai-legend').innerHTML = [...AI_SERIES].reverse().map(([k, l]) => `<span><span class="sw ai-${k}"></span>${l}</span>`).join('');
    const tot = k => rows.reduce((s, r) => s + r[k], 0), all = tot('none') + tot('assisted') + tot('primary');
    const aiAll = tot('assisted') + tot('primary'), firstAi = rows.find(r => r.assisted + r.primary);
    $('#ov-ai-read').textContent = `${all} claims are recorded since January 2024, ${aiAll} of them with AI involvement` +
      (firstAi ? ` (the first in ${label(firstAi.m)})` : '') + `. The busiest month is ${label(peak.m)} with ${peak.n}, ` +
      `${peak.assisted + peak.primary} of them AI-assisted or AI-led. Hover a column for its numbers.`;
    $('#ov-ai-table').innerHTML = `<thead><tr><th>Month</th>${[...AI_SERIES].reverse().map(([, l]) => `<th>${l}</th>`).join('')}<th>Total</th></tr></thead><tbody>${
      rows.filter(r => r.n).reverse().map(r => `<tr><td>${label(r.m)}</td>${[...AI_SERIES].reverse().map(([k]) => `<td class="num">${r[k] || ''}</td>`).join('')}<td class="num">${r.n}</td></tr>`).join('')}</tbody>`;
  }

  let problemsTable = null, pendingDomain = '';
  inits.problems = () => {
    problemsTable = makeTable($('#pr-table'), [colStar, colTitle, colDomain, colKind, colStatus, colPrize, colAI, colLatest, colYear],
      DATA.entries, { metaEl: $('#pr-meta'), clearBtn: $('#pr-clear'), onRow: openEntry, noun: 'entries',
        defaultSort: { key: 'latest', dir: 'desc' } });
    if (pendingDomain) problemsTable.setFilter('domain', pendingDomain);
  };

  inits.prizes = () => {
    const P = DATA.entries.filter(e => e.prize);
    const act = P.filter(e => e.prize.active);
    const big = [...act].sort((a, b) => (prizeUSD(b) || 0) - (prizeUSD(a) || 0))[0];
    $('#pz-bottom').innerHTML = `<b>Bottom line:</b> ${act.length} of ${P.length} prizes in the catalog are active.
      ${big ? `The largest open one is <a href="#" data-open="${esc(big.id)}">${esc(big.title)}</a> at about ${fmtUSD(prizeUSD(big))}.` : ''}`;
    const cols = [colStar, colTitle, colDomain,
      { key: 'sponsor', label: 'Sponsor', get: e => e.prize.sponsor || '', filter: 'contains', tip: 'Who pays.' },
      { key: 'prize', label: 'Amount', tip: 'Advertised amount in its own currency, with the amount paid out where it differs and is known. Sorted by approximate US dollar value; muted = no longer active.',
        get: prizeUSD, firstDir: 'desc', cls: 'num', filter: false,
        render: e => `<span class="${e.prize.active ? '' : 'off'}">${esc(fmtAmt(e.prize)) || '—'}</span>` +
          (e.prize.currency && e.prize.currency !== 'USD' && prizeUSD(e) != null ? `<span class="sub">≈ ${fmtUSD(prizeUSD(e))}</span>` : '') },
      { key: 'active', label: 'Active', tip: 'Whether the prize can still be won.', get: e => e.prize.active ? 'yes' : 'no', fmt: cap,
        render: e => e.prize.active ? 'Yes' : 'No' },
      { key: 'deadline', label: 'Deadline', tip: 'Last date to claim or submit, where one exists.', get: e => e.prize.deadline || '', cls: 'num', filter: false },
      colStatus];
    makeTable($('#pz-table'), cols, P, { metaEl: $('#pz-meta'), clearBtn: $('#pz-clear'), onRow: openEntry, noun: 'prizes',
      defaultSort: { key: 'prize', dir: 'desc' } });
  };

  function allEvents() {
    return DATA.entries.flatMap(e => (e.events || []).filter(ev => ev.kind !== 'posed').map(ev => ({ ...ev, e })))
      .sort((a, b) => b.date.localeCompare(a.date));
  }
  const eventLi = ev => `<li class="ev"><span class="date">${esc(ev.date)}</span><span class="kind ${esc(ev.kind)}">${esc(ev.kind)}${ev.ai_involved ? ' · AI' : ''}</span>
    ${star(ev.e.id)}<span class="body"><span class="t" data-open="${esc(ev.e.id)}">${esc(ev.e.title)}</span>${statusPill(ev.e.status)}<br>
    ${ev.who ? `<span class="who">${esc(ev.who)}:</span> ` : ''}${esc(ev.note)}
    ${ev.url ? ` <a href="${esc(safeUrl(ev.url))}" target="_blank" rel="noopener">source</a>` : ''}</span></li>`;

  inits.activity = () => {
    const all = allEvents();
    const kinds = [...new Set(all.map(x => x.kind))].sort();
    const doms = [...new Set(all.map(x => x.e.domain))].sort();
    $('#ac-filters').innerHTML = `
      <label>Since <select id="ac-since"><option value="2026">2026</option><option value="2025" selected>2025</option>
        <option value="2020">2020</option><option value="">all time</option></select></label>
      <label>Kind <select id="ac-kind"><option value="">all</option>${kinds.map(k => `<option value="${k}">${cap(k)}</option>`).join('')}</select></label>
      <label>Field <select id="ac-dom"><option value="">all</option>${doms.map(d => `<option value="${d}">${esc(dom(d))}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="ac-ai"> AI involved only</label>
      <span class="hint" id="ac-meta"></span>`;
    const draw = () => {
      const since = $('#ac-since').value, k = $('#ac-kind').value, d = $('#ac-dom').value, ai = $('#ac-ai').checked;
      const out = all.filter(x => (!since || x.date >= since) && (!k || x.kind === k) && (!d || x.e.domain === d) && (!ai || x.ai_involved));
      $('#ac-meta').textContent = `${out.length} events`;
      $('#ac-list').innerHTML = out.map(eventLi).join('') || '<li class="hint">No events match.</li>';
    };
    $('#ac-filters').addEventListener('change', draw); draw();
  };

  inits.catalogs = () => {
    const cols = [
      { key: 'name', label: 'Catalog', filter: 'contains', search: c => `${c.name} ${c.scope} ${c.notes || ''}`,
        render: c => `<b><a href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener">${esc(c.name)}</a></b><span class="sub">${esc(c.scope)}</span>`, cls: 'title',
        tip: 'Name and scope of the external catalog.' },
      { key: 'kind', label: 'Type', tip: 'Problems · prizes · formal (machine-checkable statements) · dataset · list', fmt: cap, render: c => esc(cap(c.kind)) },
      { key: 'fields', label: 'Fields', get: c => (c.fields || []).join(', '), setValues: c => c.fields || [], fmt: dom,
        render: c => (c.fields || []).map(f => `<span class="tag">${esc(dom(f))}</span>`).join(''), tip: 'Fields it covers.' },
      { key: 'size', label: 'Size', get: c => c.size || '', filter: false, tip: 'Approximate number of items, as reported by the catalog itself.' },
      { key: 'machine_readable', label: 'Machine-readable', get: c => c.machine_readable || 'no', fmt: cap, render: c => esc(cap(c.machine_readable || 'no')), tip: 'Whether the catalog offers a download, API or structured file we could import later.' },
      { key: 'maintainer', label: 'Maintainer', get: c => c.maintainer || '', filter: 'contains' },
      { key: 'notes', label: 'Notes', get: c => c.notes || '', filter: false },
    ];
    makeTable($('#ct-table'), cols, DATA.catalogs, { metaEl: $('#ct-meta'), clearBtn: $('#ct-clear'), noun: 'catalogs',
      defaultSort: { key: 'name', dir: 'asc' } });
  };

  inits.about = () => {
    $('#ab-status').innerHTML = STATUS.map(([s, l, t]) => `<dt>${statusPill(s)}</dt><dd>${esc(t)}</dd>`).join('');
    $('#ab-kind').innerHTML = Object.entries(KIND).map(([k, t]) => `<dt>${cap(k)}</dt><dd>${esc(t)}</dd>`).join('');
    if (DATA.repo) { $('#ab-correct').href = issueUrl('correction.yml'); $('#ab-suggest').href = issueUrl('new-entry.yml'); $('#ab-repo').href = DATA.repo; }
  };

  // ---------- bookmarks tab ----------
  let bmClearArmed = false;
  function renderBookmarks() {
    const ids = [...BM.keys()];
    const rows = ids.filter(id => byId.has(id)).map(id => byId.get(id))
      .sort((a, b) => (BM.get(b.id) || '').localeCompare(BM.get(a.id) || '') || a.title.localeCompare(b.title));
    const missing = ids.filter(id => !byId.has(id));
    $('#bm-list').innerHTML = rows.length ? rows.map(e => {
      const ev = latestEvent(e);
      return `<li class="bm-item">${star(e.id)}
        <div><span class="t" data-open="${esc(e.id)}">${esc(e.title)}</span>${statusPill(e.status)}
          <div class="hint">${esc(dom(e.domain))}${e.prize ? ` · prize ${e.prize.active ? '' : '(closed) '}${esc(fmtAmt(e.prize) || 'yes')}` : ''}
          ${BM.get(e.id) ? ` · bookmarked ${esc(BM.get(e.id))}` : ''}</div>
          ${ev ? `<div class="bm-ev"><span class="date">${esc(ev.date)}</span> <span class="kind ${esc(ev.kind)}">${esc(ev.kind)}</span>
            ${esc(ev.note)}</div>` : ''}</div></li>`;
    }).join('') : `<li class="hint">No bookmarks yet. Click ☆ beside any entry in the Catalog, Prizes or Recent activity
      tabs, or in an entry's detail panel.</li>`;
    $('#bm-meta').textContent = `${rows.length} bookmarked${missing.length ? ` · ${missing.length} no longer in the catalog (kept)` : ''}`;
  }
  inits.bookmarks = () => {
    renderBookmarks();
    bmListeners.push(renderBookmarks);
    $('#bm-export').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), bookmarks: Object.fromEntries(BM) }, null, 1)],
        { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob),
        download: `big-problems-bookmarks-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('#bm-import').addEventListener('click', () => $('#bm-file').click());
    $('#bm-file').addEventListener('change', async ev => {
      const f = ev.target.files[0]; if (!f) return;
      try {
        const raw = JSON.parse(await f.text());
        const inc = raw.bookmarks ?? raw;
        const pairs = Array.isArray(inc) ? inc.map(id => [String(id), '']) : Object.entries(inc).map(([k, v]) => [k, String(v || '')]);
        let added = 0;
        pairs.forEach(([id, d]) => { if (/^[a-z0-9][a-z0-9-]*$/.test(id) && !BM.has(id)) { BM.set(id, d); added++; } });
        saveBM(); $('#bm-msg').textContent = `Imported ${added} new bookmark${added === 1 ? '' : 's'} (merged with existing).`;
      } catch (err) { $('#bm-msg').textContent = `Could not read that file: ${err.message}`; }
      ev.target.value = '';
    });
    $('#bm-clear').addEventListener('click', () => {
      if (!bmClearArmed) {
        bmClearArmed = true; $('#bm-clear').textContent = 'Click again to remove all';
        setTimeout(() => { bmClearArmed = false; $('#bm-clear').textContent = 'Clear all'; }, 4000);
        return;
      }
      BM.clear(); saveBM(); bmClearArmed = false; $('#bm-clear').textContent = 'Clear all';
      $('#bm-msg').textContent = 'All bookmarks removed. Re-import an exported file to restore them.';
    });
  };

  // ---------- boot ----------
  fetch('data.json', { cache: 'no-cache' }).then(r => r.json()).then(d => {
    DATA = d; d.entries.forEach(e => byId.set(e.id, e)); saveBM();
    const newest = d.entries.flatMap(e => (e.events || []).map(ev => ev.date)).sort().pop() || '—';
    const verified = d.entries.map(e => e.last_verified).sort().pop() || '—';
    const ageDays = (Date.now() - Date.parse(verified)) / 864e5;
    const st = $('#stamp');
    st.textContent = `Built ${d.generated} · ${d.entries.length} entries · newest event ${newest}`;
    if (ageDays > 60) { st.classList.add('stale'); st.textContent += ` · not re-verified for ${Math.round(ageDays)} days`; }
    route();
  }).catch(err => {
    document.querySelector('main').innerHTML = `<div class="card">Could not load data.json (${esc(err.message)}). Run
      <code>python3 scripts/build.py</code> and serve <code>site/</code> over HTTP.</div>`;
  });
})();
