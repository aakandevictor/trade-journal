const $ = id => document.getElementById(id);
const db = supabase.createClient('https://gwmkzkofpksqzmkikxwz.supabase.co', 'sb_publishable_rql4hvFUDerEgmPXMKPing_Ru9HLB_-');
let trades = [], uid, target;
const say = x => { $('msg').textContent = x };
const bad = e => { if (e) say('Error: ' + e.message); return !!e };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
$('date').value = today;
$('month').value = today.slice(0, 7);
const sum = a => Math.round(a.reduce((s, t) => s + t.r, 0) * 100) / 100;
const fmt = n => (n > 0 ? '+' : n < 0 ? '' : '±') + n + 'R';
const cls = n => n > 0 ? 'win' : n < 0 ? 'loss' : '';
const count = (a, s) => a.filter(t => t.status === s).length;

function el(parent, tag, text, c) {
  const e = document.createElement(tag);
  e.textContent = text;
  if (c) e.className = c;
  parent.append(e);
  return e;
}

function group(id, name, a) {
  const d = el($(id), 'div', '', 'row');
  el(d, 'span', name);
  const n = sum(a), b = count(a, 'be');
  el(d, 'span', count(a, 'win') + 'W ' + count(a, 'loss') + 'L' + (b ? ' ' + b + 'BE' : '') + ', ' + fmt(n), cls(n));
}

function draw() {
  const m = trades.filter(t => t.date.startsWith($('month').value)).sort((a, b) => a.date.localeCompare(b.date));
  const hit = m.filter(t => t.status !== 'nt'), w = count(hit, 'win'), l = count(hit, 'loss'), n = sum(hit);
  $('total').textContent = fmt(n);
  $('total').className = cls(n);
  ['stats', 'quarters', 'weeks', 'reasons', 'list'].forEach(i => $(i).textContent = '');
  [[hit.length, 'Triggered'], [w + 'W ' + l + 'L', 'Wins and losses'], [w + l ? (w / (w + l) * 100).toFixed(1) + '%' : '–', 'Win rate, no breakevens'], [m.length - hit.length, 'Not triggered'], [hit.length ? (n / hit.length).toFixed(2) + 'R' : '–', 'Average per trade']].forEach(([v, k]) => {
    const d = el($('stats'), 'div', '', 'box');
    el(d, 'b', v);
    el(d, 'span', k);
  });
  const y = $('month').value.slice(0, 4);
  $('qh').textContent = 'By quarter, ' + y;
  for (let q = 1; q <= 4; q++) {
    const a = trades.filter(t => t.status !== 'nt' && t.date.startsWith(y) && Math.ceil(+t.date.slice(5, 7) / 3) === q), wins = a.filter(t => t.status === 'win');
    group('quarters', 'Q' + q + (wins.length ? ', avg win ' + (sum(wins) / wins.length).toFixed(2) + 'R' : ''), a);
  }
  for (let i = 1; i <= 5; i++) {
    const a = hit.filter(t => Math.ceil(+t.date.slice(8) / 7) === i);
    if (a.length) group('weeks', 'Week ' + i, a);
  }
  ['Rejection', 'Break'].forEach(x => group('reasons', x, hit.filter(t => t.reason === x)));
  m.forEach(t => {
    const d = el($('list'), 'div', '', 'row');
    el(d, 'span', t.date.slice(8) + ' ' + t.pair + ', ' + t.reason);
    el(d, 'span', t.status === 'nt' ? 'Not triggered' : fmt(t.r), cls(t.r));
    const b = el(d, 'button', 'Delete');
    b.onclick = () => {
      if (b.textContent === 'Delete') {
        b.textContent = 'Confirm';
        return;
      }
      remove(t);
    };
    ['before', 'after'].forEach(k => {
      const p = el(d, 'button', (t[k + '_path'] ? 'View ' : 'Add ') + k);
      p.type = 'button';
      p.onclick = () => t[k + '_path'] ? show(t, k) : pick(t, k);
    });
  });
  if (!m.length) el($('list'), 'small', 'No trades this month yet. Add your first one above.');
}

async function load() {
  const { data, error } = await db.from('trades').select('*').order('date');
  if (bad(error)) return;
  trades = data.map(t => ({ ...t, r: +t.r }));
  draw();
}

async function session(s) {
  uid = s && s.user.id;
  $('login').hidden = !!s;
  $('app').hidden = !s;
  if (s) await load();
  else {
    trades = [];
    $('view').hidden = true;
  }
}

db.auth.getSession().then(({ data }) => session(data.session));
$('login').onsubmit = async e => {
  e.preventDefault();
  say('Logging in…');
  const { data, error } = await db.auth.signInWithPassword({ email: $('email').value, password: $('pass').value });
  if (bad(error)) return;
  say('');
  $('pass').value = '';
  session(data.session);
};
$('out').onclick = async () => {
  await db.auth.signOut();
  session(null);
};
$('f').onsubmit = async e => {
  e.preventDefault();
  const s = $('status').value, v = Math.abs(parseFloat($('r').value));
  if ((s === 'win' || s === 'loss') && !v) {
    say('Enter the R for this trade.');
    return;
  }
  const btn = e.submitter;
  btn.disabled = true;
  const { error } = await db.from('trades').insert({ date: $('date').value, pair: $('pair').value.trim().toUpperCase(), reason: $('reason').value, status: s, r: s === 'win' ? v : s === 'loss' ? -v : 0 });
  btn.disabled = false;
  if (bad(error)) return;
  $('month').value = $('date').value.slice(0, 7);
  $('pair').value = $('r').value = '';
  say('Trade saved.');
  load();
};

async function remove(t) {
  const { error } = await db.from('trades').delete().eq('id', t.id);
  if (bad(error)) return;
  const p = [t.before_path, t.after_path].filter(Boolean);
  if (p.length) await db.storage.from('shots').remove(p);
  load();
}

function pick(t, k) {
  target = [t, k];
  $('file').value = '';
  $('file').click();
}

$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  const [t, k] = target;
  say('Uploading…');
  try {
    const img = await createImageBitmap(f), s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = img.width * s;
    c.height = img.height * s;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)), path = uid + '/' + t.id + '-' + k + '.jpg';
    let { error } = await db.storage.from('shots').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
    if (bad(error)) return;
    ({ error } = await db.from('trades').update({ [k + '_path']: path }).eq('id', t.id));
    if (bad(error)) return;
    say(k + ' image saved.');
    load();
  } catch (e) {
    say('Could not upload that image.');
  }
};

async function show(t, k) {
  const { data, error } = await db.storage.from('shots').createSignedUrl(t[k + '_path'], 3600);
  if (bad(error)) return;
  target = [t, k];
  $('shot').src = data.signedUrl;
  $('view').hidden = false;
}

$('shut').onclick = () => $('view').hidden = true;
$('swap').onclick = () => {
  $('view').hidden = true;
  pick(...target);
};
$('import').onclick = async () => {
  let a;
  try {
    a = JSON.parse($('backup').value).map(t => ({ date: t.date, pair: t.pair, reason: t.reason, status: t.status, r: t.r }));
  } catch (e) {
    say('That text is not a valid backup.');
    return;
  }
  const key = t => [t.date, t.pair, t.reason, t.status, +t.r].join(), have = new Set(trades.map(key)), add = a.filter(t => !have.has(key(t)));
  if (add.length) {
    const { error } = await db.from('trades').insert(add);
    if (bad(error)) return;
  }
  $('backup').value = '';
  say(add.length + ' trades imported.');
  load();
};
$('month').onchange = draw;
