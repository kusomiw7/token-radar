// Token Radar dashboard.
//
// Reads the board the entry's program wrote (window.RADAR in data.js)
// and renders it as a page a reader can use: the ranked board, a detail
// view for every protocol, and filters. No network: every number on the
// page comes from the snapshot the program already scored.
//
// Deep links: the page reads its own hash on load, so a state can be
// shared or screenshotted directly:
//   #tab=board|live  which table to show
//   #q=<text>        search text
//   #category=<name> category filter
//   #chain=<name>    chain filter
//   #watchlist=1     watchlist rows only
//   #sort=<key>:<asc|desc>
//   #detail=<slug>   open a protocol's detail view

(function () {
  'use strict';

  var main = document.getElementById('board');
  var RADAR = window.RADAR || null;

  // ---------- small DOM helper ----------

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clamp(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }

  // ---------- formatting ----------

  function commas(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // Short money: $2.75B, $464.9M, $843K, $512.
  function money(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function moneyFull(n) {
    if (n === null || n === undefined) return '—';
    return '$' + commas(n);
  }

  function signedPct(n) {
    if (n === null || n === undefined) return '—';
    return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  }

  function multipleText(n) {
    if (n === null || n === undefined) return '—';
    return '×' + n.toFixed(3);
  }

  function ageText(days) {
    if (days === null || days === undefined) return 'age unknown';
    if (days < 365) return days + ' days';
    return (days / 365).toFixed(1) + ' yrs';
  }

  function dateText(iso) {
    return iso || 'unknown';
  }

  function chainsText(chains) {
    if (!chains || chains.length === 0) return 'no chain listed';
    if (chains.length <= 3) return chains.join(', ');
    return chains.slice(0, 3).join(', ') + ' +' + (chains.length - 3) + ' more';
  }

  // ---------- the value model, as the page explains it ----------
  //
  // The factors below are read from the data, not assumed: the model
  // constants ride in RADAR.model and the market multiple in
  // RADAR.market_multiple, both written by the program that scored the
  // board. The sandbox and the detail view reuse this one function.

  function growthFactor(changePct) {
    var m = RADAR.model;
    var change = changePct === null || changePct === undefined ? 0 : changePct;
    return 1 + m.growth_weight * clamp(change, m.growth_floor, m.growth_cap) / 100;
  }

  function maturityFactor(ageDays) {
    var m = RADAR.model;
    var age = ageDays === null || ageDays === undefined ? m.unknown_age_days : ageDays;
    return m.maturity_floor + m.maturity_range * Math.min(age, m.maturity_days) / m.maturity_days;
  }

  function marketMultiple() {
    var m = RADAR.model;
    return clamp(RADAR.market_multiple, m.multiple_floor, m.multiple_cap);
  }

  function estimateImplied(tvl, changePct, ageDays) {
    return Math.round(tvl * marketMultiple() * growthFactor(changePct) * maturityFactor(ageDays));
  }

  // ---------- state ----------

  var watchSet = null;
  if (RADAR) watchSet = new Set(RADAR.watchlist || []);

  var state = {
    tab: 'board',       // 'board' (pre-token rows) or 'live' (tokens trading)
    q: '',
    category: 'all',
    chain: 'all',
    watchlistOnly: false,
    sort: 'rank',
    dir: 1,             // 1 ascending, -1 descending
    selected: null      // slug of the open detail view, or null
  };

  function readHash() {
    var params = new URLSearchParams(window.location.hash.slice(1));
    if (params.get('tab') === 'live') state.tab = 'live';
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlistOnly = true;
    var sort = params.get('sort');
    if (sort) {
      var parts = sort.split(':');
      if (parts[0]) state.sort = parts[0];
      if (parts[1] === 'desc') state.dir = -1;
      if (parts[1] === 'asc') state.dir = 1;
    }
    if (params.get('detail')) state.selected = params.get('detail');
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('watchlist', '1');
    if (state.sort !== 'rank' || state.dir !== 1) {
      params.set('sort', state.sort + ':' + (state.dir === 1 ? 'asc' : 'desc'));
    }
    if (state.selected) params.set('detail', state.selected);
    var hash = params.toString();
    var url = hash
      ? window.location.pathname + window.location.search + '#' + hash
      : window.location.pathname + window.location.search;
    history.replaceState(null, '', url);
  }

  // ---------- one shape for both tables ----------
  //
  // Board rows (pre-token) and live rows (token already trading) arrive
  // in different shapes, so each is normalised once into the same view
  // model. The board tab and the live tab then share one table.

  function boardView(row) {
    return {
      key: 'board:' + row.slug,
      slug: row.slug,
      name: row.name,
      category: row.category || 'Uncategorised',
      chains: row.chains || [],
      tvl: row.tvl_usd,
      change: row.change_7d,
      value: row.implied_value_usd,
      valueKind: 'implied',
      rank: row.rank,
      age: row.age_days,
      listedAt: row.listed_at,
      status: 'pre-token',
      onWatchlist: watchSet.has(row.slug),
      growth: row.growth_multiplier,
      maturity: row.maturity_multiplier,
      steps: row.farm_steps || []
    };
  }

  function liveView(row) {
    return {
      key: 'live:' + row.slug,
      slug: row.slug,
      name: row.name,
      category: row.category || 'Uncategorised',
      chains: row.chains || [],
      tvl: row.tvl_usd,
      change: row.change_7d,
      value: row.mcap_usd,
      valueKind: 'mcap',
      rank: null,
      age: null,
      listedAt: null,
      status: 'live',
      onWatchlist: false,
      growth: null,
      maturity: null,
      steps: []
    };
  }

  function allCategories() {
    var seen = {};
    var out = [];
    RADAR.rows.forEach(function (row) {
      var name = row.category || 'Uncategorised';
      if (!seen[name]) { seen[name] = true; out.push(name); }
    });
    return out.sort();
  }

  function allChains() {
    var seen = {};
    var out = [];
    RADAR.rows.forEach(function (row) {
      (row.chains || []).forEach(function (chain) {
        if (!seen[chain]) { seen[chain] = true; out.push(chain); }
      });
    });
    return out.sort();
  }

  // ---------- filtering and sorting ----------

  function matchesQuery(view) {
    if (!state.q) return true;
    var needle = state.q.toLowerCase();
    var hay = (view.name + ' ' + view.slug + ' ' + view.category).toLowerCase();
    return hay.indexOf(needle) !== -1;
  }

  function visibleRows() {
    var source = state.tab === 'live' ? RADAR.live : RADAR.rows;
    var views = source.map(state.tab === 'live' ? liveView : boardView);
    if (state.tab === 'board') {
      if (state.watchlistOnly) views = views.filter(function (v) { return v.onWatchlist; });
      if (state.category !== 'all') views = views.filter(function (v) { return v.category === state.category; });
      if (state.chain !== 'all') views = views.filter(function (v) { return v.chains.indexOf(state.chain) !== -1; });
    }
    views = views.filter(matchesQuery);
    return sortViews(views);
  }

  function sortValue(view, key) {
    if (key === 'rank') return view.rank === null ? Infinity : view.rank;
    if (key === 'value') return view.value === null ? -Infinity : view.value;
    if (key === 'tvl') return view.tvl === null ? -Infinity : view.tvl;
    if (key === 'change') return view.change === null ? -Infinity : view.change;
    if (key === 'age') return view.age === null ? -Infinity : view.age;
    if (key === 'name') return view.name.toLowerCase();
    return 0;
  }

  function sortViews(views) {
    var key = state.sort;
    var dir = state.dir;
    return views.slice().sort(function (a, b) {
      var va = sortValue(a, key);
      var vb = sortValue(b, key);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      // Ties break toward the better rank, then the name.
      var ra = a.rank === null ? Infinity : a.rank;
      var rb = b.rank === null ? Infinity : b.rank;
      if (ra !== rb) return ra - rb;
      return a.name < b.name ? -1 : 1;
    });
  }

  function totalForTab() {
    return state.tab === 'live' ? RADAR.live.length : RADAR.rows.length;
  }

  // ---------- shell: the parts that never re-render ----------

  var countEl = null;
  var theadEl = null;
  var tbodyEl = null;
  var searchInput = null;
  var categorySelect = null;
  var chainSelect = null;
  var sortSelect = null;
  var watchlistCheck = null;
  var tabButtons = {};

  function buildHeader(shell) {
    var top = el('header', 'top');
    var brand = el('div', 'brand');
    brand.appendChild(el('span', 'mark'));
    brand.appendChild(el('span', 'brand-name', 'TOKEN RADAR'));
    top.appendChild(brand);
    var meta = el('div', 'top-meta');
    meta.appendChild(el('span', null, 'Snapshot ' + RADAR.as_of));
    meta.appendChild(el('span', null, RADAR.board_size + ' rows on the board'));
    meta.appendChild(el('span', null, 'Model ' + RADAR.model_version));
    top.appendChild(meta);
    shell.appendChild(top);
  }

  function factRow(label, value) {
    var row = el('div', 'fact');
    row.appendChild(el('span', null, label));
    row.appendChild(el('b', null, value));
    return row;
  }

  function buildLede(shell) {
    var lede = el('section', 'lede');
    var intro = el('div');
    intro.appendChild(el('h1', null, 'Which pre-token protocol is worth farming next?'));
    var p = el('p', null,
      'Every protocol below records no token yet. The board ranks them by ' +
      'implied value: what a token would be worth if the protocol kept ' +
      'going exactly as its snapshot shows. Open any row for the working ' +
      'behind its value and the steps to farm it.');
    intro.appendChild(p);
    lede.appendChild(intro);

    var top = RADAR.rows[0];
    var facts = el('div', 'facts');
    facts.appendChild(factRow('On the watchlist', String(RADAR.watchlist_size)));
    facts.appendChild(factRow('Rows on the board', String(RADAR.board_size)));
    facts.appendChild(factRow('Early rows below the floor', String(RADAR.early_size)));
    facts.appendChild(factRow('Live tokens set aside', String(RADAR.live_size)));
    facts.appendChild(factRow('Market multiple', RADAR.market_multiple.toFixed(3) + '× · n=' + RADAR.live_calibration_n));
    facts.appendChild(factRow('Top implied value', money(top.implied_value_usd)));
    lede.appendChild(facts);
    shell.appendChild(lede);
  }

  function buildChart(shell) {
    var panel = el('section', 'panel chart');
    panel.appendChild(el('h2', null, 'Largest implied values'));
    var rows = el('div', 'chart-rows');
    var top = RADAR.rows.slice().sort(function (a, b) {
      return b.implied_value_usd - a.implied_value_usd;
    }).slice(0, 8);
    var max = top.length ? top[0].implied_value_usd : 1;
    top.forEach(function (row) {
      var line = el('div', 'chart-row');
      line.appendChild(el('span', null, '#' + row.rank + ' ' + row.name));
      var track = el('span', 'bar-track');
      var fill = el('span', 'bar-fill');
      fill.style.width = (100 * row.implied_value_usd / max).toFixed(1) + '%';
      track.appendChild(fill);
      line.appendChild(track);
      line.appendChild(el('span', 'num', money(row.implied_value_usd)));
      rows.appendChild(line);
    });
    panel.appendChild(rows);
    shell.appendChild(panel);
  }

  function field(labelText, control) {
    var wrap = el('div', 'field');
    var label = el('label', null, labelText);
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
  }

  function selectOption(select, value, label) {
    var option = el('option', null, label);
    option.value = value;
    select.appendChild(option);
  }

  function buildControls(shell) {
    var controls = el('div', 'controls');

    searchInput = el('input');
    searchInput.type = 'search';
    searchInput.placeholder = 'Name, slug or category…';
    searchInput.setAttribute('aria-label', 'Search protocols');
    searchInput.value = state.q;
    searchInput.addEventListener('input', function () {
      state.q = searchInput.value;
      refreshTable();
      writeHash();
    });
    controls.appendChild(field('Search', searchInput));

    categorySelect = el('select');
    categorySelect.setAttribute('aria-label', 'Filter by category');
    selectOption(categorySelect, 'all', 'All categories');
    allCategories().forEach(function (name) {
      selectOption(categorySelect, name, name);
    });
    categorySelect.value = allCategories().indexOf(state.category) !== -1 ? state.category : 'all';
    if (categorySelect.value === 'all' && state.category !== 'all') state.category = 'all';
    categorySelect.addEventListener('change', function () {
      state.category = categorySelect.value;
      refreshTable();
      writeHash();
    });
    controls.appendChild(field('Category', categorySelect));

    chainSelect = el('select');
    chainSelect.setAttribute('aria-label', 'Filter by chain');
    selectOption(chainSelect, 'all', 'All chains');
    allChains().forEach(function (name) {
      selectOption(chainSelect, name, name);
    });
    chainSelect.value = allChains().indexOf(state.chain) !== -1 ? state.chain : 'all';
    if (chainSelect.value === 'all' && state.chain !== 'all') state.chain = 'all';
    chainSelect.addEventListener('change', function () {
      state.chain = chainSelect.value;
      refreshTable();
      writeHash();
    });
    controls.appendChild(field('Chain', chainSelect));

    sortSelect = el('select');
    sortSelect.setAttribute('aria-label', 'Sort by');
    selectOption(sortSelect, 'rank', 'Rank');
    selectOption(sortSelect, 'value', state.tab === 'live' ? 'Market cap' : 'Implied value');
    selectOption(sortSelect, 'tvl', 'TVL');
    selectOption(sortSelect, 'change', '7-day change');
    selectOption(sortSelect, 'name', 'Name');
    selectOption(sortSelect, 'age', 'Age');
    sortSelect.value = state.sort;
    sortSelect.addEventListener('change', function () {
      setSort(sortSelect.value, state.sort === sortSelect.value ? state.dir : defaultDir(sortSelect.value));
    });
    controls.appendChild(field('Sort by', sortSelect));

    var check = el('label', 'check');
    watchlistCheck = el('input');
    watchlistCheck.type = 'checkbox';
    watchlistCheck.checked = state.watchlistOnly;
    watchlistCheck.addEventListener('change', function () {
      state.watchlistOnly = watchlistCheck.checked;
      refreshTable();
      writeHash();
    });
    check.appendChild(watchlistCheck);
    check.appendChild(document.createTextNode('Watchlist only'));
    controls.appendChild(check);

    var tabs = el('div', 'tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Which table to show');
    [['board', 'Pre-token board'], ['live', 'Live tokens']].forEach(function (pair) {
      var button = el('button', null, pair[1]);
      button.type = 'button';
      button.setAttribute('aria-pressed', state.tab === pair[0] ? 'true' : 'false');
      button.addEventListener('click', function () {
        state.tab = pair[0];
        if (state.tab === 'live') {
          state.sort = 'value';
          state.dir = -1;
          sortSelect.value = 'value';
        } else {
          state.sort = 'rank';
          state.dir = 1;
          sortSelect.value = 'rank';
        }
        syncTabs();
        refreshTable();
        writeHash();
      });
      tabButtons[pair[0]] = button;
      tabs.appendChild(button);
    });
    controls.appendChild(tabs);

    countEl = el('span', 'count');
    controls.appendChild(countEl);

    shell.appendChild(controls);
  }

  function defaultDir(key) {
    if (key === 'rank' || key === 'name' || key === 'age') return 1;
    return -1;
  }

  function setSort(key, dir) {
    if (state.sort === key) {
      state.dir = dir === undefined ? -state.dir : dir;
    } else {
      state.sort = key;
      state.dir = dir === undefined ? defaultDir(key) : dir;
    }
    sortSelect.value = state.sort;
    refreshTable();
    writeHash();
  }

  function syncTabs() {
    Object.keys(tabButtons).forEach(function (key) {
      tabButtons[key].setAttribute('aria-pressed', state.tab === key ? 'true' : 'false');
    });
    watchlistCheck.disabled = state.tab !== 'board';
    categorySelect.disabled = state.tab !== 'board';
    chainSelect.disabled = state.tab !== 'board';
    var valueOption = sortSelect.querySelector('option[value="value"]');
    if (valueOption) valueOption.textContent = valueLabel();
  }

  // ---------- the table ----------

  var tableWrapEl = null;
  var emptyEl = null;
  var dialogEl = null;

  function valueLabel() {
    return state.tab === 'live' ? 'Market cap' : 'Implied value';
  }

  function buildTable(shell) {
    var panel = el('div', 'panel');
    tableWrapEl = el('div', 'table-wrap');
    var table = el('table');
    theadEl = el('thead');
    tbodyEl = el('tbody');
    table.appendChild(theadEl);
    table.appendChild(tbodyEl);
    tableWrapEl.appendChild(table);
    panel.appendChild(tableWrapEl);
    shell.appendChild(panel);

    emptyEl = el('div', 'empty');
    emptyEl.style.display = 'none';
    emptyEl.appendChild(el('h2', null, 'No protocols match these filters'));
    emptyEl.appendChild(el('p', null, 'Loosen the search, or clear the filters to see the whole board again.'));
    var clear = el('button', 'button primary', 'Clear filters');
    clear.type = 'button';
    clear.addEventListener('click', function () {
      state.q = '';
      state.category = 'all';
      state.chain = 'all';
      state.watchlistOnly = false;
      searchInput.value = '';
      categorySelect.value = 'all';
      chainSelect.value = 'all';
      watchlistCheck.checked = false;
      refreshTable();
      writeHash();
    });
    emptyEl.appendChild(clear);
    shell.appendChild(emptyEl);
  }

  function headButton(label, key) {
    var button = el('button', null, label);
    button.type = 'button';
    if (state.sort === key) {
      button.textContent = label + (state.dir === 1 ? ' ▲' : ' ▼');
    }
    button.addEventListener('click', function () { setSort(key); });
    return button;
  }

  function buildHead() {
    theadEl.textContent = '';
    var row = el('tr');
    var columns = [
      ['#', 'rank'],
      ['Protocol', 'name'],
      ['TVL', 'tvl'],
      ['7d', 'change'],
      [valueLabel(), 'value'],
      ['Status', null]
    ];
    columns.forEach(function (pair) {
      var th = el('th');
      if (pair[1]) th.appendChild(headButton(pair[0], pair[1]));
      else th.textContent = pair[0];
      row.appendChild(th);
    });
    theadEl.appendChild(row);
  }

  function buildBody(views) {
    tbodyEl.textContent = '';
    var max = 0;
    views.forEach(function (v) {
      if (v.value !== null && v.value > max) max = v.value;
    });
    views.forEach(function (view) {
      var tr = el('tr');
      tr.tabIndex = 0;
      if (state.selected === view.slug) tr.setAttribute('data-selected', 'true');
      tr.addEventListener('click', function () { openDetail(view.slug); });
      tr.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDetail(view.slug);
        }
      });

      tr.appendChild(el('td', 'num', view.rank === null ? '—' : String(view.rank)));

      var nameCell = el('td');
      var nameBox = el('div', 'name');
      nameBox.appendChild(el('b', null, view.name));
      nameBox.appendChild(el('span', 'sub', view.slug + ' · ' + view.category));
      nameBox.appendChild(el('span', 'sub', chainsText(view.chains)));
      nameCell.appendChild(nameBox);
      tr.appendChild(nameCell);

      tr.appendChild(el('td', 'num', money(view.tvl)));

      var changeCell = el('td', 'num', signedPct(view.change));
      if (view.change !== null && view.change > 0) changeCell.classList.add('pos');
      if (view.change !== null && view.change < 0) changeCell.classList.add('neg');
      tr.appendChild(changeCell);

      var valueCell = el('td');
      var implied = el('div', 'implied');
      implied.appendChild(el('span', 'num', money(view.value)));
      var bar = el('span', 'bar');
      var fill = el('i');
      fill.style.width = max > 0 && view.value !== null
        ? (100 * view.value / max).toFixed(1) + '%'
        : '0%';
      bar.appendChild(fill);
      implied.appendChild(bar);
      valueCell.appendChild(implied);
      tr.appendChild(valueCell);

      var statusCell = el('td');
      var status = el('span', 'status' + (view.status === 'live' ? ' live' : ''),
        view.status === 'live' ? 'Live token' : 'Pre-token');
      statusCell.appendChild(status);
      if (view.onWatchlist) {
        statusCell.appendChild(document.createTextNode(' '));
        statusCell.appendChild(el('span', 'watch', 'WATCHLIST'));
      }
      tr.appendChild(statusCell);

      tbodyEl.appendChild(tr);
    });
  }

  function refreshTable() {
    syncTabs();
    var views = visibleRows();
    buildHead();
    buildBody(views);
    countEl.textContent = views.length + ' of ' + totalForTab() + ' shown';
    // Note: the stylesheet sets display on .empty, which beats the
    // hidden attribute, so visibility is set inline instead.
    tableWrapEl.style.display = views.length === 0 ? 'none' : '';
    emptyEl.style.display = views.length === 0 ? '' : 'none';
  }

  // ---------- the detail view ----------

  function splitStep(text) {
    var main = text;
    var cost = null;
    var time = null;
    var atCost = text.indexOf(' Cost: ');
    if (atCost !== -1) {
      main = text.slice(0, atCost);
      var rest = text.slice(atCost + 7);
      var atTime = rest.indexOf(' Time: ');
      if (atTime !== -1) {
        cost = rest.slice(0, atTime);
        time = rest.slice(atTime + 7);
      } else {
        cost = rest;
      }
    }
    return { main: main, cost: cost, time: time };
  }

  function equationRow(label, value) {
    var row = el('div');
    row.appendChild(el('span', null, label));
    row.appendChild(el('b', null, value));
    return row;
  }

  function findView(slug) {
    var found = null;
    RADAR.rows.some(function (row) {
      if (row.slug === slug) { found = boardView(row); return true; }
      return false;
    });
    if (found) return found;
    RADAR.live.some(function (row) {
      if (row.slug === slug) { found = liveView(row); return true; }
      return false;
    });
    return found;
  }

  function detailSection(title) {
    var section = el('section', 'detail-section');
    section.appendChild(el('h3', null, title));
    return section;
  }

  function openDetail(slug) {
    var view = findView(slug);
    if (!view) return;
    state.selected = slug;
    dialogEl.textContent = '';

    var head = el('div', 'detail-head');
    var headText = el('div');
    var statusLine = view.status === 'live' ? 'LIVE TOKEN · ALREADY TRADING' : 'PRE-TOKEN' + (view.onWatchlist ? ' · ON THE WATCHLIST' : ' · EARLY');
    headText.appendChild(el('span', 'sub', statusLine));
    headText.appendChild(el('h2', null, view.name));
    headText.appendChild(el('span', 'sub', view.slug + ' · ' + view.category + ' · ' + chainsText(view.chains)));
    head.appendChild(headText);
    var close = el('button', 'close', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeDetail);
    head.appendChild(close);
    dialogEl.appendChild(head);

    var valueSection = detailSection(view.status === 'live' ? 'What it trades at' : 'How rank ' + view.rank + ' is built');
    var equation = el('div', 'equation');
    if (view.status === 'live') {
      equation.appendChild(equationRow('Market cap', moneyFull(view.value)));
      equation.appendChild(equationRow('TVL', moneyFull(view.tvl)));
      equation.appendChild(equationRow('Multiple (mcap / TVL)',
        view.tvl ? multipleText(view.value / view.tvl) : '—'));
      equation.appendChild(equationRow('Market multiple, for reference', multipleText(marketMultiple())));
    } else {
      equation.appendChild(equationRow('TVL', moneyFull(view.tvl)));
      equation.appendChild(equationRow('Market multiple', multipleText(marketMultiple())));
      equation.appendChild(equationRow('Growth · 7-day ' + signedPct(view.change), multipleText(view.growth)));
      equation.appendChild(equationRow('Maturity · ' + ageText(view.age), multipleText(view.maturity)));
      equation.appendChild(equationRow('Implied value', moneyFull(view.value)));
    }
    valueSection.appendChild(equation);
    dialogEl.appendChild(valueSection);

    if (view.status === 'live') {
      var note = detailSection('Why it is listed here');
      note.appendChild(el('p', 'why',
        'This protocol already has a token trading, so it carries no farm ' +
        'plan and no implied value. It is listed so the calibration behind ' +
        'the board can be checked: the market multiple above is measured ' +
        'from ' + RADAR.live_calibration_n + ' tokens like this one.'));
      dialogEl.appendChild(note);
    } else {
      var steps = detailSection('How to farm it');
      var list = el('ol', 'steps');
      view.steps.forEach(function (text) {
        var parts = splitStep(text);
        var item = el('li');
        item.appendChild(el('b', null, parts.main));
        if (parts.cost !== null) {
          var costLine = 'Cost: ' + parts.cost;
          if (parts.time !== null) costLine += ' · Time: ' + parts.time;
          item.appendChild(el('span', 'cost', costLine));
        }
        list.appendChild(item);
      });
      steps.appendChild(list);
      dialogEl.appendChild(steps);

      var why = detailSection('Why this rank');
      var tracked = view.listedAt
        ? 'tracked since ' + dateText(view.listedAt) + ' (' + ageText(view.age) + ')'
        : 'listing date unreported (' + ageText(view.age) + ')';
      var whyText = 'Ranks #' + view.rank + ' of ' + RADAR.board_size + ': ' +
        moneyFull(view.tvl) + ' of TVL, a 7-day change of ' + signedPct(view.change) + ', ' +
        tracked + '. Its DefiLlama record carries no token; the record is ' +
        'not proof it has none.' +
        (view.onWatchlist
          ? ' It is on the watchlist: TVL at or above ' + money(RADAR.floor_usd) + ' with no token recorded.'
          : ' It sits below the watchlist floor of ' + money(RADAR.floor_usd) + ' — an early find, not a lesser one.');
      why.appendChild(el('p', 'why', whyText));
      dialogEl.appendChild(why);
    }

    if (!dialogEl.open) dialogEl.showModal();
    writeHash();
    refreshTable();
  }

  function closeDetail() {
    state.selected = null;
    if (dialogEl.open) dialogEl.close();
    writeHash();
    refreshTable();
  }

  // ---------- the model, the sandbox, and the footer ----------

  function buildModel(shell) {
    var m = RADAR.model;
    var panel = el('section', 'panel model');
    panel.appendChild(el('h2', null, 'How the implied value is built'));
    var formula = el('div', 'formula');
    formula.appendChild(el('div', null, 'implied value = TVL × market multiple × growth × maturity'));
    formula.appendChild(el('div', null,
      'market multiple ' + RADAR.market_multiple.toFixed(4) +
      ' — the median mcap/TVL of ' + RADAR.live_calibration_n +
      ' protocols whose token already trades (p25 ' + RADAR.live_calibration_p25 +
      ', p75 ' + RADAR.live_calibration_p75 + '), clamped to ' +
      m.multiple_floor + '–' + m.multiple_cap + '.'));
    formula.appendChild(el('div', null,
      'growth = 1 + ' + m.growth_weight + ' × 7-day change, with the change clamped to ' +
      m.growth_floor + '%…+' + m.growth_cap + '%.'));
    formula.appendChild(el('div', null,
      'maturity = ' + m.maturity_floor + ' + ' + m.maturity_range + ' × age / ' +
      m.maturity_days + ' days, capped at ' + m.maturity_days +
      ' days; an unknown age counts as ' + m.unknown_age_days + ' days.'));
    formula.appendChild(el('div', null,
      'Rank is the implied value, highest first. A value is this radar\u2019s own claim ' +
      'about what a launch would be worth if the protocol kept going as its ' +
      'snapshot shows — not a prediction that a token will launch, or when.'));
    panel.appendChild(formula);

    var sandbox = el('div', 'sandbox');
    var tvlInput = el('input');
    tvlInput.type = 'number';
    tvlInput.min = '0';
    tvlInput.step = '1000000';
    tvlInput.value = '500000000';
    var changeInput = el('input');
    changeInput.type = 'number';
    changeInput.step = '1';
    changeInput.value = '10';
    var ageInput = el('input');
    ageInput.type = 'number';
    ageInput.min = '0';
    ageInput.step = '30';
    ageInput.value = '365';
    var out = el('span', 'sandbox-note');

    function recompute() {
      var tvl = parseFloat(tvlInput.value);
      var change = parseFloat(changeInput.value);
      var age = parseFloat(ageInput.value);
      if (isNaN(tvl) || tvl < 0) tvl = 0;
      if (isNaN(change)) change = 0;
      if (isNaN(age) || age < 0) age = m.unknown_age_days;
      var value = estimateImplied(tvl, change, age);
      out.textContent = 'Implied value: ' + moneyFull(value) +
        '  (×' + marketMultiple().toFixed(3) +
        ' × ' + growthFactor(change).toFixed(3) +
        ' × ' + maturityFactor(age).toFixed(3) + ')';
    }
    [tvlInput, changeInput, ageInput].forEach(function (input) {
      input.addEventListener('input', recompute);
    });
    sandbox.appendChild(field('Try it: TVL ($)', tvlInput));
    sandbox.appendChild(field('7-day change (%)', changeInput));
    sandbox.appendChild(field('Age (days)', ageInput));
    sandbox.appendChild(out);
    panel.appendChild(sandbox);
    recompute();
    shell.appendChild(panel);
  }

  function buildFoot(shell) {
    var foot = el('footer', 'foot');
    foot.appendChild(el('p', null,
      'Figures from the sealed DefiLlama snapshot dated ' + RADAR.as_of + ': ' +
      RADAR.board_size + ' rows on the board, ' + RADAR.watchlist_size +
      ' of them on the watchlist, ' + RADAR.live_size +
      ' live tokens set aside so the calibration can be checked.'));
    foot.appendChild(el('p', null,
      'A protocol is called pre-token when its record carries no token. The ' +
      'record is not proof: a listed protocol may still have a token its ' +
      'record does not carry, and a wrapped, staked or bridged product of a ' +
      'token that already trades is not a launch waiting to happen.'));
    foot.appendChild(el('p', null,
      'Implied values are this entry\u2019s own claim, never one the snapshot makes.'));
    shell.appendChild(foot);
  }

  // ---------- boot ----------

  function boot() {
    if (!RADAR || !RADAR.rows || !RADAR.live) {
      main.setAttribute('aria-busy', 'false');
      var empty = el('div', 'empty');
      empty.appendChild(el('h2', null, 'No radar data was loaded'));
      empty.appendChild(el('p', null,
        'The dashboard expects its data beside the page. Re-run the entry program to write it.'));
      main.appendChild(empty);
      return;
    }
    readHash();
    var sortKeys = ['rank', 'value', 'tvl', 'change', 'name', 'age'];
    if (sortKeys.indexOf(state.sort) === -1) {
      state.sort = 'rank';
      state.dir = 1;
    }
    if (state.tab === 'live' && state.sort === 'rank') {
      state.sort = 'value';
      state.dir = -1;
    }

    var shell = el('div', 'shell');
    main.appendChild(shell);
    buildHeader(shell);
    buildLede(shell);
    buildChart(shell);
    buildControls(shell);
    buildTable(shell);
    buildModel(shell);
    buildFoot(shell);

    dialogEl = document.createElement('dialog');
    dialogEl.className = 'detail';
    document.body.appendChild(dialogEl);
    dialogEl.addEventListener('close', function () {
      if (state.selected !== null) {
        state.selected = null;
        writeHash();
        refreshTable();
      }
    });

    syncTabs();
    refreshTable();
    if (state.selected) openDetail(state.selected);
    main.setAttribute('aria-busy', 'false');
  }

  boot();
})();
