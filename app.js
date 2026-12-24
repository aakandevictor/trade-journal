const $ = id => document.getElementById(id);
const SUPABASE_URL = 'https://gwmkzkofpksqzmkikxwz.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_rql4hvFUDerEgmPXMKPing_Ru9HLB_-';
const SHARE_FUNCTION_URL = SUPABASE_URL + '/functions/v1/view-share';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const state = {
  trades: [],
  uid: null,
  period: 'month',
  editing: null,
  imageTarget: null,
  viewer: false,
  viewerToken: null,
  permissions: null,
  sharedPeriod: null
};

$('month-picker').value = today.slice(0, 7);
$('year-picker').value = today.slice(0, 4);
$('trade-date').value = today;

function message(text, type) {
  $('msg').textContent = text || '';
  $('msg').dataset.state = type || 'info';
}

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

function reportError(context, error) {
  message(context + ': ' + errorText(error), 'error');
}

function node(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function formatR(value) {
  const rounded = Number(Number(value || 0).toFixed(2));
  return (rounded > 0 ? '+' : rounded < 0 ? '' : '±') + rounded + 'R';
}

function formatDate(value) {
  return new Date(value + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function formatStatus(status) {
  return { win: 'Win', loss: 'Loss', be: 'Breakeven', nt: 'Not triggered' }[status] || 'Unknown outcome';
}

function byDateAndCreated(a, b) {
  const dateOrder = (a.date || '').localeCompare(b.date || '');
  if (dateOrder) return dateOrder;
  return (a.created_at || '').localeCompare(b.created_at || '');
}

function tradesForPeriod() {
  const month = $('month-picker').value;
  const year = state.period === 'month' && month ? month.slice(0, 4) : $('year-picker').value;
  return state.trades.filter(trade => {
    if (state.period === 'month') return month && trade.date.startsWith(month);
    if (state.period === 'quarter') {
      return trade.date.slice(0, 4) === year && Math.ceil(Number(trade.date.slice(5, 7)) / 3) === Number($('quarter-select').value);
    }
    return true;
  }).sort(byDateAndCreated);
}

function addStat(container, label, value, className) {
  const card = node(container, 'article', '', 'stat-card');
  node(card, 'span', value, 'stat-value' + (className ? ' ' + className : ''));
  node(card, 'span', label, 'stat-label');
}

function triggeredTrades(trades) {
  return trades.filter(trade => trade.status !== 'nt');
}

function tradeResult(trades) {
  return trades.reduce((total, trade) => total + (Number(trade.r) || 0), 0);
}

function renderStats(trades) {
  const container = $('stats');
  container.replaceChildren();
  const triggered = triggeredTrades(trades);
  const wins = triggered.filter(trade => trade.status === 'win').length;
  const losses = triggered.filter(trade => trade.status === 'loss').length;
  const winLossCount = wins + losses;
  const winRate = winLossCount ? (wins / winLossCount * 100).toFixed(1) + '%' : '—';

  let peak = 0;
  let equity = 0;
  let maxDrawdown = 0;
  let streak = 0;
  let longestStreak = 0;
  triggered.forEach(trade => {
    if (trade.status === 'loss') {
      streak += 1;
      longestStreak = Math.max(longestStreak, streak);
    } else {
      streak = 0;
    }
    equity += Number(trade.r) || 0;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  });

  addStat(container, 'Win rate', winRate);
  addStat(container, 'Max drawdown', formatR(-maxDrawdown), maxDrawdown ? 'loss' : '');
  addStat(container, 'Losing streak', longestStreak + (longestStreak === 1 ? ' trade' : ' trades'));
  addStat(container, 'Triggered', String(triggered.length));
  addStat(container, 'Not triggered', String(trades.length - triggered.length));
  addStat(container, 'Average R', triggered.length ? formatR(tradeResult(triggered) / triggered.length) : '—');
}

function groupSummary(trades) {
  const triggered = triggeredTrades(trades);
  return {
    wins: triggered.filter(trade => trade.status === 'win').length,
    losses: triggered.filter(trade => trade.status === 'loss').length,
    result: tradeResult(triggered)
  };
}

function addGroupRow(container, label, trades) {
  const row = node(container, 'div', '', 'group-row');
  node(row, 'span', label, 'group-name');
  const detail = node(row, 'span', '', 'group-detail');
  const stats = groupSummary(trades);
  node(detail, 'span', stats.wins + 'W / ' + stats.losses + 'L');
  node(detail, 'span', formatR(stats.result), 'group-r' + (stats.result < 0 ? ' loss' : ''));
}

function renderGroupStats(trades) {
  const direction = $('direction-stats');
  const condition = $('condition-stats');
  direction.replaceChildren();
  condition.replaceChildren();

  addGroupRow(direction, 'Buy', trades.filter(trade => trade.direction === 'buy'));
  addGroupRow(direction, 'Sell', trades.filter(trade => trade.direction === 'sell'));
  const missingDirection = trades.filter(trade => !trade.direction);
  if (missingDirection.length) addGroupRow(direction, 'Direction not set', missingDirection);

  addGroupRow(condition, 'Trending', trades.filter(trade => trade.market_condition === 'trending'));
  addGroupRow(condition, 'Ranging', trades.filter(trade => trade.market_condition === 'ranging'));
  const missingCondition = trades.filter(trade => !trade.market_condition);
  if (missingCondition.length) addGroupRow(condition, 'Condition not set', missingCondition);
}

function addBreakdownRow(container, label, trades) {
  const row = node(container, 'div', '', 'breakdown-row');
  node(row, 'span', label, 'breakdown-name');
  const detail = node(row, 'span', '', 'breakdown-detail');
  const stats = groupSummary(trades);
  node(detail, 'span', stats.wins + 'W / ' + stats.losses + 'L');
  node(detail, 'span', formatR(stats.result), 'breakdown-r' + (stats.result < 0 ? ' loss' : ''));
}

function selectedYear() {
  if (state.period === 'month' && $('month-picker').value) return $('month-picker').value.slice(0, 4);
  return $('year-picker').value;
}

function renderBreakdowns(trades) {
  const weeks = $('weeks');
  weeks.replaceChildren();
  const monthView = state.viewer
    ? state.sharedPeriod && state.sharedPeriod.type === 'month'
    : state.period === 'month';
  $('weekly-section').hidden = !monthView;
  if (monthView) {
    for (let week = 1; week <= 5; week += 1) {
      const weekTrades = trades.filter(trade => Math.ceil(Number(trade.date.slice(8, 10)) / 7) === week);
      if (weekTrades.length) addBreakdownRow(weeks, 'Week ' + week, weekTrades);
    }
    if (!weeks.childElementCount) node(weeks, 'p', 'No trades in this month.', 'muted');
  }

  if (state.viewer) {
    $('quarters-section').hidden = true;
    return;
  }
  $('quarters-section').hidden = false;
  const year = selectedYear();
  $('quarters-heading').textContent = 'Quarterly breakdown · ' + year;
  const quarters = $('quarters');
  quarters.replaceChildren();
  for (let quarter = 1; quarter <= 4; quarter += 1) {
    const quarterTrades = state.trades.filter(trade =>
      trade.date.slice(0, 4) === year &&
      Math.ceil(Number(trade.date.slice(5, 7)) / 3) === quarter
    );
    addBreakdownRow(quarters, 'Q' + quarter, quarterTrades);
  }
}

function svgElement(tag, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
  return element;
}

function renderEquityCurve(trades) {
  const chart = $('equity-chart');
  chart.replaceChildren();
  const values = [0];
  trades.forEach(trade => values.push(values[values.length - 1] + (Number(trade.r) || 0)));
  $('curve-trades').textContent = trades.length + (trades.length === 1 ? ' trade' : ' trades');

  if (!trades.length) {
    const empty = svgElement('text', { x: 320, y: 112, class: 'chart-empty' });
    empty.textContent = 'No triggered trades in this period';
    chart.append(empty);
    return;
  }

  const width = 640, height = 220, padding = 18;
  let minimum = Math.min(...values), maximum = Math.max(...values);
  if (minimum === maximum) {
    minimum -= 1;
    maximum += 1;
  }
  const x = index => padding + index * (width - padding * 2) / Math.max(values.length - 1, 1);
  const y = value => height - padding - (value - minimum) * (height - padding * 2) / (maximum - minimum);
  const zeroY = y(0);
  chart.append(svgElement('line', { x1: padding, y1: zeroY, x2: width - padding, y2: zeroY, class: 'chart-grid chart-zero' }));
  chart.append(svgElement('line', { x1: padding, y1: padding, x2: width - padding, y2: padding, class: 'chart-grid' }));
  const points = values.map((value, index) => x(index) + ',' + y(value)).join(' ');
  const lineColor = values[values.length - 1] < 0 ? 'var(--loss)' : 'var(--win)';
  chart.append(svgElement('polyline', { points, class: 'chart-line', stroke: lineColor }));
  chart.append(svgElement('circle', {
    cx: x(values.length - 1),
    cy: y(values[values.length - 1]),
    r: 5,
    class: 'chart-dot',
    fill: lineColor
  }));
}

function periodLabel() {
  if (state.viewer) return sharePeriodLabel(state.sharedPeriod);
  if (state.period === 'all') return 'All recorded trades';
  if (state.period === 'quarter') return $('year-picker').value + ' · Q' + $('quarter-select').value;
  const value = $('month-picker').value;
  return value ? new Date(value + '-01T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Select a month';
}

function sharePeriodLabel(period) {
  if (!period || period.type === 'all') return 'All recorded trades';
  if (period.type === 'quarter') return period.year + ' · Q' + period.quarter;
  return new Date(period.month + '-01T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

async function requestSharedData(token) {
  const response = await fetch(SHARE_FUNCTION_URL, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    body: JSON.stringify({ token })
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('The sharing service could not load this journal.');
  return response.json();
}

function showUnavailableShare() {
  $('login').hidden = true;
  $('app').hidden = true;
  $('share-open').hidden = true;
  $('add-trade').hidden = true;
  $('viewer-badge').hidden = false;
  message('This link is not available', 'error');
}

function applySharedData(data, token) {
  if (!data || !data.permissions || !Array.isArray(data.trades) ||
      typeof data.permissions.results !== 'boolean' ||
      typeof data.permissions.screenshots !== 'boolean' ||
      typeof data.permissions.notes !== 'boolean') {
    throw new Error('The sharing service returned an invalid response.');
  }
  state.viewer = true;
  state.viewerToken = token;
  state.permissions = data.permissions;
  state.sharedPeriod = data.period;
  state.period = 'all';
  state.trades = data.trades.map(trade => ({ ...trade }));
  document.body.classList.add('is-viewer');
  $('login').hidden = true;
  $('app').hidden = false;
  $('share-open').hidden = true;
  $('add-trade').hidden = true;
  $('viewer-badge').hidden = false;
  $('period-card').hidden = true;
  $('results-panel').hidden = !state.permissions.results;
  $('import-open').hidden = true;
  $('out').hidden = true;
  $('image-replace').hidden = true;
  $('trades-eyebrow').textContent = 'Shared activity';
  $('footer-label').textContent = 'Shared journal · View only';
  $('viewer-period').textContent = 'Shared period: ' + sharePeriodLabel(state.sharedPeriod);
  $('viewer-period').hidden = false;
  message('');
  draw();
}

async function initializeSharedView(token) {
  state.viewer = true;
  $('login').hidden = true;
  $('app').hidden = true;
  $('share-open').hidden = true;
  $('add-trade').hidden = true;
  $('viewer-badge').hidden = false;
  document.body.classList.add('is-viewer');
  message('Loading shared journal…');
  try {
    const data = await requestSharedData(token);
    if (!data) {
      showUnavailableShare();
      return;
    }
    applySharedData(data, token);
  } catch (error) {
    $('app').hidden = true;
    message(errorText(error), 'error');
  }
}

function signedUrl(path) {
  return db.storage.from('shots').createSignedUrl(path, 3600);
}

async function setCardPreview(image, empty, path, label) {
  if (!path) {
    image.hidden = true;
    empty.hidden = false;
    return;
  }
  image.hidden = true;
  empty.hidden = true;
  const { data, error } = await signedUrl(path);
  if (error) {
    reportError('Could not load ' + label.toLowerCase() + ' preview', error);
    empty.hidden = false;
    return;
  }
  image.src = data.signedUrl;
  image.hidden = false;
}

function imageSlot(trade, slot) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'image-slot';
  const path = trade[slot + '_path'];
  const sharedUrl = state.viewer && state.permissions.screenshots ? trade[slot + '_url'] : null;
  const hasImage = state.viewer ? !!sharedUrl : !!path;
  button.setAttribute('aria-label', (hasImage ? 'View ' : 'Add ') + slot + ' image');
  const image = document.createElement('img');
  image.alt = slot === 'before' ? 'Before trade preview' : 'After trade preview';
  image.hidden = true;
  const empty = node(button, 'span', '', 'image-slot-empty');
  node(empty, 'span', '+');
  node(empty, 'small', slot === 'before' ? 'Before' : 'After');
  node(button, 'span', slot === 'before' ? 'Before' : 'After', 'image-slot-label');
  button.prepend(image);
  if (state.viewer) {
    if (sharedUrl) {
      image.src = sharedUrl;
      image.hidden = false;
      empty.hidden = true;
    } else {
      empty.hidden = false;
    }
  } else {
    setCardPreview(image, empty, path, slot === 'before' ? 'Before' : 'After').catch(error => reportError('Could not load image preview', error));
  }
  button.addEventListener('click', () => {
    if (state.viewer) {
      openSharedImage(trade, slot);
      return;
    }
    if (trade[slot + '_path']) {
      openImage(trade, slot);
    } else {
      state.imageTarget = { trade, slot };
      $('image-file').click();
    }
  });
  return button;
}

function renderTradeCard(trade) {
  const card = node($('list'), 'article', '', 'trade-card');
  const heading = node(card, 'div', '', 'trade-card-heading');
  const titleGroup = node(heading, 'div');
  const direction = trade.direction ? trade.direction[0].toUpperCase() + trade.direction.slice(1) : 'Direction not set';
  node(titleGroup, 'h3', direction + ', ' + formatDate(trade.date), 'trade-title');
  if (!state.viewer || state.permissions.results) {
    node(titleGroup, 'p', formatStatus(trade.status), 'trade-subtitle');
    const value = trade.status === 'nt' ? 'Not triggered' : formatR(trade.r);
    node(heading, 'span', value, 'trade-result' + (Number(trade.r) < 0 ? ' loss' : ''));
  }

  const tags = node(card, 'div', '', 'trade-tags');
  node(tags, 'span', trade.market_condition ? trade.market_condition[0].toUpperCase() + trade.market_condition.slice(1) : 'Condition not set', 'trade-tag');
  node(tags, 'span', 'XAUUSD', 'trade-tag');

  if (trade.note && (!state.viewer || state.permissions.notes)) node(card, 'p', trade.note, 'trade-note');

  if (!state.viewer || state.permissions.screenshots) {
    const slots = node(card, 'div', '', 'image-slots');
    slots.append(imageSlot(trade, 'before'), imageSlot(trade, 'after'));
  }

  if (state.viewer) return;
  const actions = node(card, 'div', '', 'trade-actions');
  const edit = node(actions, 'button', 'Edit', 'small-button');
  edit.type = 'button';
  edit.addEventListener('click', () => openTradeEditor(trade));
  const remove = node(actions, 'button', 'Delete', 'small-button danger');
  remove.type = 'button';
  remove.addEventListener('click', () => deleteTrade(trade));
}

function renderTrades(trades) {
  const list = $('list');
  list.replaceChildren();
  const newestFirst = trades.slice().sort((a, b) => byDateAndCreated(b, a));
  $('trade-count').textContent = '(' + newestFirst.length + ')';
  newestFirst.forEach(renderTradeCard);
  if (!newestFirst.length) {
    node(list, 'p', state.viewer ? 'No trades in this shared period.' : 'No trades in this period. Add your first trade above.', 'empty-state');
  }
}

function draw() {
  const trades = tradesForPeriod();
  if (state.viewer && !state.permissions.results) {
    renderTrades(trades);
    return;
  }
  const triggered = triggeredTrades(trades);
  const total = tradeResult(triggered);
  $('total').textContent = formatR(total);
  $('total').classList.toggle('loss', total < 0);
  $('period-label').textContent = periodLabel();
  renderEquityCurve(triggered);
  renderStats(trades);
  renderGroupStats(trades);
  renderBreakdowns(trades);
  renderTrades(trades);
}

async function load() {
  try {
    const { data, error } = await db.from('trades')
      .select('*')
      .order('date', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      reportError('Could not load trades. Check the Supabase table columns and run supabase-migration.sql if needed', error);
      return;
    }
    state.trades = (data || []).map(trade => ({ ...trade, r: Number(trade.r) || 0 }));
    draw();
  } catch (error) {
    reportError('Could not load trades', error);
  }
}

async function setSession(session) {
  state.uid = session && session.user ? session.user.id : null;
  $('login').hidden = !!session;
  $('app').hidden = !session;
  $('add-trade').hidden = !session;
  $('share-open').hidden = !session;
  $('viewer-badge').hidden = true;
  document.body.classList.remove('is-viewer');
  $('footer-label').textContent = 'Private journal · XAUUSD';
  if (session) {
    await load();
  } else {
    state.trades = [];
    $('list').replaceChildren();
    $('direction-stats').replaceChildren();
    $('condition-stats').replaceChildren();
    $('stats').replaceChildren();
    $('weeks').replaceChildren();
    $('quarters').replaceChildren();
  }
}

async function initialize() {
  const shareToken = new URLSearchParams(window.location.search).get('share');
  if (shareToken !== null) {
    await initializeSharedView(shareToken);
    return;
  }
  try {
    const { data, error } = await db.auth.getSession();
    if (error) {
      reportError('Could not restore your session', error);
      return;
    }
    await setSession(data.session);
  } catch (error) {
    reportError('Could not restore your session', error);
  }
}

$('login').addEventListener('submit', async event => {
  event.preventDefault();
  message('Logging in…');
  try {
    const { data, error } = await db.auth.signInWithPassword({
      email: $('email').value,
      password: $('pass').value
    });
    if (error) {
      reportError('Could not log in', error);
      return;
    }
    $('pass').value = '';
    message('');
    await setSession(data.session);
  } catch (error) {
    reportError('Could not log in', error);
  }
});

$('out').addEventListener('click', async () => {
  try {
    const { error } = await db.auth.signOut();
    if (error) {
      reportError('Could not log out', error);
      return;
    }
    await setSession(null);
    message('Logged out.', 'success');
  } catch (error) {
    reportError('Could not log out', error);
  }
});

function setPeriod(period) {
  state.period = period;
  document.querySelectorAll('.period-tab').forEach(button => {
    const active = button.dataset.period === period;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('month-picker-wrap').hidden = period !== 'month';
  $('quarter-picker').hidden = period !== 'quarter';
  draw();
}

document.querySelectorAll('.period-tab').forEach(button => {
  button.addEventListener('click', () => setPeriod(button.dataset.period));
});
$('month-picker').addEventListener('change', draw);
$('year-picker').addEventListener('change', draw);
$('quarter-select').addEventListener('change', draw);

function syncSharePeriod() {
  const period = $('share-period').value;
  $('share-month-wrap').hidden = period !== 'month';
  $('share-quarter-wrap').hidden = period !== 'quarter';
}

function sharePeriodFromRow(row) {
  return {
    type: row.period_type,
    month: row.period_month,
    year: row.period_year,
    quarter: row.period_quarter
  };
}

function shareUrl(token) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('share', token);
  return url.toString();
}

function createShareToken() {
  if (!window.crypto || !window.crypto.getRandomValues) {
    throw new Error('Secure random tokens are unavailable. Open the site over HTTPS.');
  }
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.className = 'visually-hidden';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Copy was blocked. Select and copy the link manually.');
}

function renderShareLinks(rows) {
  const list = $('share-list');
  list.replaceChildren();
  const now = Date.now();
  const active = rows.filter(row => !row.revoked && (!row.expires_at || Date.parse(row.expires_at) > now));
  if (!active.length) {
    node(list, 'p', 'No active links.', 'muted');
    return;
  }
  active.forEach(row => {
    const card = node(list, 'article', '', 'share-card');
    const details = node(card, 'div');
    node(details, 'p', sharePeriodLabel(sharePeriodFromRow(row)), 'share-card-title');
    const expiry = row.expires_at
      ? 'Expires ' + new Date(row.expires_at).toLocaleString()
      : 'Until you turn it off';
    node(details, 'p', expiry, 'share-card-meta');
    const actions = node(card, 'div', '', 'share-card-actions');
    const copy = node(actions, 'button', 'Copy', 'small-button');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      try {
        await copyText(shareUrl(row.token));
        message('Share link copied.', 'success');
      } catch (error) {
        reportError('Could not copy link', error);
      }
    });
    const revoke = node(actions, 'button', 'Turn off', 'small-button danger');
    revoke.type = 'button';
    revoke.addEventListener('click', () => revokeShareLink(row));
  });
}

async function loadShareLinks() {
  if (!state.uid) return;
  try {
    const { data, error } = await db.from('share_links')
      .select('id,token,period_type,period_month,period_year,period_quarter,expires_at,revoked,created_at')
      .eq('owner_id', state.uid)
      .eq('revoked', false)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    renderShareLinks(data || []);
  } catch (error) {
    reportError('Could not load active share links', error);
  }
}

async function revokeShareLink(row) {
  if (!window.confirm('Turn off this share link? Anyone using it will lose access.')) return;
  try {
    const { error } = await db.from('share_links')
      .update({ revoked: true })
      .eq('id', row.id)
      .eq('owner_id', state.uid);
    if (error) throw new Error(error.message);
    message('Share link turned off.', 'success');
    await loadShareLinks();
  } catch (error) {
    reportError('Could not turn off share link', error);
  }
}

function openShareManager() {
  $('share-form').reset();
  $('share-period').value = state.period;
  $('share-month').value = $('month-picker').value || today.slice(0, 7);
  $('share-year').value = $('year-picker').value || today.slice(0, 4);
  $('share-quarter').value = $('quarter-select').value || '1';
  $('share-results').checked = true;
  $('share-screenshots').checked = true;
  $('share-notes').checked = false;
  $('share-everything').checked = false;
  $('share-expiry').value = '7';
  $('created-link').hidden = true;
  syncSharePeriod();
  $('share-dialog').showModal();
  loadShareLinks();
}

$('share-open').addEventListener('click', openShareManager);
$('share-close').addEventListener('click', () => $('share-dialog').close());
$('share-period').addEventListener('change', syncSharePeriod);
$('refresh-shares').addEventListener('click', loadShareLinks);
$('share-everything').addEventListener('change', () => {
  const include = $('share-everything').checked;
  $('share-results').checked = include;
  $('share-screenshots').checked = include;
  $('share-notes').checked = include;
});
['share-results', 'share-screenshots', 'share-notes'].forEach(id => {
  $(id).addEventListener('change', () => {
    $('share-everything').checked =
      $('share-results').checked &&
      $('share-screenshots').checked &&
      $('share-notes').checked;
  });
});
$('copy-created-link').addEventListener('click', async () => {
  try {
    await copyText($('share-url').value);
    message('Share link copied.', 'success');
  } catch (error) {
    reportError('Could not copy link', error);
  }
});
$('share-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!state.uid) {
    message('Sign in before creating a share link.', 'error');
    return;
  }
  let token;
  try {
    token = createShareToken();
  } catch (error) {
    reportError('Could not create secure share link', error);
    return;
  }

  const periodType = $('share-period').value;
  const record = {
    owner_id: state.uid,
    token,
    period_type: periodType,
    period_month: periodType === 'month' ? $('share-month').value : null,
    period_year: periodType === 'quarter' ? Number($('share-year').value) : null,
    period_quarter: periodType === 'quarter' ? Number($('share-quarter').value) : null,
    include_results: $('share-results').checked,
    include_screenshots: $('share-screenshots').checked,
    include_notes: $('share-notes').checked,
    expires_at: $('share-expiry').value === 'never'
      ? null
      : new Date(Date.now() + Number($('share-expiry').value) * 86400000).toISOString()
  };
  if (periodType === 'month' && !record.period_month) {
    message('Choose a month for this share link.', 'error');
    return;
  }
  if (periodType === 'quarter' &&
      (!Number.isInteger(record.period_year) || record.period_year < 1970 || record.period_year > 2100)) {
    message('Choose a valid year for this share link.', 'error');
    return;
  }

  const createButton = $('share-create');
  createButton.disabled = true;
  try {
    const { error } = await db.from('share_links').insert(record);
    if (error) throw new Error(error.message);
    $('share-url').value = shareUrl(token);
    $('created-link').hidden = false;
    message('Share link created. Anyone with the link can view the selected data.', 'success');
    await loadShareLinks();
  } catch (error) {
    reportError('Could not create share link', error);
  } finally {
    createButton.disabled = false;
  }
});

function updateImageStatuses(trade) {
  $('before-image-status').textContent = trade && trade.before_path ? 'An image is saved; choosing a file replaces it.' : '';
  $('after-image-status').textContent = trade && trade.after_path ? 'An image is saved; choosing a file replaces it.' : '';
}

function openTradeEditor(trade) {
  state.editing = trade || null;
  $('trade-form').reset();
  $('trade-dialog-title').textContent = trade ? 'Edit trade' : 'Add trade';
  $('trade-save').textContent = trade ? 'Save changes' : 'Save trade';
  $('trade-date').value = trade ? trade.date : today;
  $('direction').value = trade && trade.direction ? trade.direction : '';
  $('market-condition').value = trade && trade.market_condition ? trade.market_condition : '';
  $('status').value = trade ? trade.status : 'win';
  $('r').value = trade ? Math.abs(Number(trade.r) || 0) : '';
  $('note').value = trade && trade.note ? trade.note : '';
  updateImageStatuses(trade);
  $('trade-dialog').showModal();
}

$('add-trade').addEventListener('click', () => openTradeEditor(null));
$('trade-close').addEventListener('click', () => $('trade-dialog').close());
$('trade-cancel').addEventListener('click', () => $('trade-dialog').close());

async function imageBlob(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the image for upload.');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85));
  if (!blob) throw new Error('Could not encode the image for upload.');
  return blob;
}

async function uploadTradeImage(trade, slot, file) {
  const blob = await imageBlob(file);
  const path = state.uid + '/' + trade.id + '-' + slot + '.jpg';
  const oldPath = trade[slot + '_path'];
  const { error: uploadError } = await db.storage.from('shots').upload(path, blob, {
    upsert: true,
    contentType: 'image/jpeg'
  });
  if (uploadError) throw new Error(uploadError.message);
  const { error: updateError } = await db.from('trades')
    .update({ [slot + '_path']: path })
    .eq('id', trade.id);
  if (updateError) throw new Error(updateError.message);
  trade[slot + '_path'] = path;
  if (oldPath && oldPath !== path) {
    const { error: removeError } = await db.storage.from('shots').remove([oldPath]);
    if (removeError) return 'Image saved, but old image cleanup failed: ' + removeError.message;
  }
  return '';
}

$('trade-form').addEventListener('submit', async event => {
  event.preventDefault();
  const status = $('status').value;
  const enteredR = Number($('r').value);
  if ((status === 'win' || status === 'loss') && (!Number.isFinite(enteredR) || enteredR <= 0)) {
    message('Enter a positive R amount for a win or loss.', 'error');
    $('r').focus();
    return;
  }

  const payload = {
    date: $('trade-date').value,
    pair: 'XAUUSD',
    direction: $('direction').value,
    market_condition: $('market-condition').value,
    status,
    r: status === 'win' ? enteredR : status === 'loss' ? -enteredR : 0,
    note: $('note').value.trim() || null
  };
  const files = {
    before: $('before-image').files[0],
    after: $('after-image').files[0]
  };
  const saveButton = $('trade-save');
  saveButton.disabled = true;
  let savedTrade;
  try {
    if (state.editing) {
      const { error } = await db.from('trades').update(payload).eq('id', state.editing.id);
      if (error) throw new Error(error.message);
      savedTrade = { ...state.editing, ...payload };
    } else {
      const { data, error } = await db.from('trades').insert(payload).select('*').single();
      if (error) throw new Error(error.message);
      savedTrade = { ...data, r: Number(data.r) || 0 };
    }
  } catch (error) {
    reportError('Could not save trade', error);
    saveButton.disabled = false;
    return;
  }

  const imageWarnings = [];
  for (const slot of ['before', 'after']) {
    if (!files[slot]) continue;
    try {
      const warning = await uploadTradeImage(savedTrade, slot, files[slot]);
      if (warning) imageWarnings.push(slot + ': ' + warning);
    } catch (error) {
      imageWarnings.push(slot + ' image upload failed: ' + errorText(error));
    }
  }

  saveButton.disabled = false;
  $('trade-dialog').close();
  if (imageWarnings.length) {
    message('Trade saved. ' + imageWarnings.join(' '), 'error');
  } else {
    message(state.editing ? 'Trade updated.' : 'Trade saved.', 'success');
  }
  state.editing = null;
  await load();
});

async function deleteTrade(trade) {
  if (!window.confirm('Delete this trade? This cannot be undone.')) return;
  try {
    const { error } = await db.from('trades').delete().eq('id', trade.id);
    if (error) {
      reportError('Could not delete trade', error);
      return;
    }
    const paths = [trade.before_path, trade.after_path].filter(Boolean);
    let cleanupError = null;
    if (paths.length) {
      const { error: storageError } = await db.storage.from('shots').remove(paths);
      cleanupError = storageError;
    }
    message(cleanupError ? 'Trade deleted, but screenshot cleanup failed: ' + cleanupError.message : 'Trade deleted.', cleanupError ? 'error' : 'success');
    await load();
  } catch (error) {
    reportError('Could not delete trade', error);
  }
}

async function openImage(trade, slot) {
  state.imageTarget = { trade, slot };
  $('image-dialog').showModal();
  await renderFullImage();
}

async function openSharedImage(trade, slot) {
  state.imageTarget = { trade, slot };
  $('image-dialog').showModal();
  await refreshSharedImage(trade, slot);
}

async function refreshSharedImage(trade, slot) {
  try {
    const data = await requestSharedData(state.viewerToken);
    if (!data) {
      $('image-dialog').close();
      showUnavailableShare();
      return;
    }
    const freshTrade = data.trades.find(item => item.id === trade.id);
    if (!freshTrade) {
      $('image-dialog').close();
      message('This screenshot is no longer available.', 'error');
      return;
    }
    applySharedData(data, state.viewerToken);
    state.imageTarget = { trade: freshTrade, slot };
    await renderFullImage();
  } catch (error) {
    reportError('Could not refresh shared screenshot', error);
  }
}

async function renderFullImage() {
  const target = state.imageTarget;
  if (!target) return;
  const { trade, slot } = target;
  $('image-title').textContent = slot === 'before' ? 'Before' : 'After';
  document.querySelectorAll('.image-switch-button').forEach(button => {
    const active = button.dataset.imageSlot === slot;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const image = $('image-full');
  const empty = $('image-empty');
  if (state.viewer) {
    const url = trade[slot + '_url'];
    if (!url) {
      image.hidden = true;
      image.removeAttribute('src');
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    image.src = url;
    image.alt = slot === 'before' ? 'Before trade screenshot' : 'After trade screenshot';
    image.hidden = false;
    return;
  }
  const path = trade[slot + '_path'];
  if (!path) {
    image.hidden = true;
    image.removeAttribute('src');
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  image.hidden = true;
  try {
    const { data, error } = await signedUrl(path);
    if (error) throw new Error(error.message);
    image.src = data.signedUrl;
    image.alt = slot === 'before' ? 'Before trade screenshot' : 'After trade screenshot';
    image.hidden = false;
  } catch (error) {
    reportError('Could not load screenshot', error);
  }
}

document.querySelectorAll('.image-switch-button').forEach(button => {
  button.addEventListener('click', async () => {
    if (!state.imageTarget) return;
    const { trade } = state.imageTarget;
    const slot = button.dataset.imageSlot;
    state.imageTarget.slot = slot;
    if (state.viewer) {
      await refreshSharedImage(trade, slot);
    } else {
      await renderFullImage();
    }
  });
});
$('image-close').addEventListener('click', () => $('image-dialog').close());
$('image-replace').addEventListener('click', () => {
  if (!state.viewer) $('image-file').click();
});
$('image-file').addEventListener('change', async () => {
  const file = $('image-file').files[0];
  const target = state.imageTarget;
  $('image-file').value = '';
  if (!file || !target) return;
  try {
    const warning = await uploadTradeImage(target.trade, target.slot, file);
    await load();
    await renderFullImage();
    message(warning || (target.slot === 'before' ? 'Before image saved.' : 'After image saved.'), warning ? 'error' : 'success');
  } catch (error) {
    reportError('Could not save image', error);
  }
});

function backupKey(trade) {
  return [trade.date, trade.status, Number(trade.r) || 0].join('|');
}

$('import-open').addEventListener('click', () => $('import-dialog').showModal());
$('import-close').addEventListener('click', () => $('import-dialog').close());
$('import-cancel').addEventListener('click', () => $('import-dialog').close());
$('import-form').addEventListener('submit', async event => {
  event.preventDefault();
  let backup;
  try {
    backup = JSON.parse($('backup').value);
  } catch (error) {
    message('That text is not valid JSON backup data.', 'error');
    return;
  }
  if (!Array.isArray(backup)) {
    message('The backup must contain a list of trades.', 'error');
    return;
  }

  const statusValues = new Set(['win', 'loss', 'be', 'nt']);
  const additions = [];
  const known = new Set(state.trades.map(backupKey));
  for (const item of backup) {
    if (!item || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || !statusValues.has(item.status)) {
      message('The backup contains a trade with an invalid date or outcome.', 'error');
      return;
    }
    const magnitude = Math.abs(Number(item.r) || 0);
    const trade = {
      date: item.date,
      pair: 'XAUUSD',
      status: item.status,
      r: item.status === 'win' ? magnitude : item.status === 'loss' ? -magnitude : 0
    };
    const key = backupKey(trade);
    if (!known.has(key)) {
      known.add(key);
      additions.push(trade);
    }
  }

  if (additions.length) {
    try {
      const { error } = await db.from('trades').insert(additions);
      if (error) throw new Error(error.message);
    } catch (error) {
      reportError('Could not import trades', error);
      return;
    }
  }
  $('backup').value = '';
  $('import-dialog').close();
  message(additions.length + ' trades imported.', 'success');
  await load();
});

initialize();

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .catch(error => console.error('Service worker registration failed.', error));
}

if (document.readyState === 'complete') {
  registerServiceWorker();
} else {
  window.addEventListener('load', registerServiceWorker, { once: true });
}
