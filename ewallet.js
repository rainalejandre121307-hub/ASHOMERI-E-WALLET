/* =====================================================================
   ASHOMERI E-WALLET (front-end demo: data is kept in this browser)
   Money is stored as integer centavos. Layers are kept apart:
     0 Config | DATA LAYER | RULES | UI helpers, then the requirements:
     A Auth & profile | B Dashboard | C P2P send/receive | D Cash in/out
     E History & receipts | F Validation & safety | Extras (Christmas, music)
   ===================================================================== */

/* ===== 0. CONFIG & CONSTANTS ===== */
const KEY = 'ashomeriWallet', SESSION = 'ashSession', MUSIC_KEY = 'ashMusic', LOGO_SRC = 'logo.jpg';
const IDLE_MS = 10 * 60 * 1000;                 // auto log-out after 10 idle minutes
// LIMITS table (centavos). Change numbers here and every screen updates.
const LIMITS = {
  unverified: { perTx: 500000, daily: 2000000, sendFee: 500, cashoutFee: 2500 },
  verified: { perTx: 100000000, daily: 500000000, sendFee: 0, cashoutFee: 1000 }
};
// Built-in recipients. Requests to them are answered automatically after a short wait.
const CONTACTS = [
  { name: 'Rain Alejandre', walletId: 'AS-1001-2002', handle: '@maria', reply: 'accepted' },
  { name: 'Basilisa Tomaquin', walletId: 'AS-3003-4004', handle: '@juan', reply: 'accepted' },
  { name: 'Maeykie Berguia', walletId: 'AS-5005-6006', handle: '@ana', reply: 'declined' }
];
const LABEL = { send: 'Sent', receive: 'Received', cashin: 'Cash In', cashout: 'Cash Out', request: 'Request', refund: 'Refund' };
const STATUS = { successful: 'Completed', pending: 'Pending', failed: 'Failed', rejected: 'Rejected', cancelled: 'Cancelled', accepted: 'Accepted', declined: 'Declined' };
const ICON = { send: '↗', receive: '↙', cashin: '＋', cashout: '↧', request: '✉', refund: '↺' };
const LOGO = '<svg class="logo" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3f7773"/><stop offset="1" stop-color="#d87a8c"/></linearGradient></defs><circle cx="24" cy="24" r="23" fill="url(#lg)"/><path d="M14 35 24 12l10 23M18 28h12" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYEOFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18 18 0 0 1 5.1-5.9M9.9 4.2A10.7 10.7 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M1 1l22 22"/></svg>';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = s => String(s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();   // input sanitising
const fmt = c => '₱ ' + (c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = d => new Date(d).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const hash = s => { let h = 5381; for (const ch of String(s)) h = (h * 33) ^ ch.charCodeAt(0); return (h >>> 0).toString(36); };  // demo-only hash
const parseAmt = s => /^\d{1,9}(\.\d{1,2})?$/.test(String(s).trim()) ? Math.round(parseFloat(s) * 100) : NaN;
const ERR = id => `<p class="err" id="${id}" role="alert"></p>`;
const wide = window.matchMedia('(min-width:768px)');

/* ===== DATA LAYER: users, wallets, transactions (limits live in LIMITS) ===== */
const migrate = d => {
  d = d && typeof d === 'object' ? d : {};
  d.users = d.users || []; d.wallets = d.wallets || []; d.tx = d.tx || [];
  d.users.forEach(u => {                          // older saves kept the balance on the user
    if (!d.wallets.some(w => w.walletId === u.walletId)) d.wallets.push({ walletId: u.walletId, currency: 'PHP', balance: u.balance || 0 });
    delete u.balance;
  });
  return d;
};
const load = () => { try { return migrate(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return migrate(null); } };
let db = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch (e) { toast('Could not save data (storage is full or blocked).', 'error'); return false; }
}
// mutate(): reload the latest data, change it, save once. All-or-nothing, and safe with two tabs open.
function mutate(fn) {
  db = load();
  try { const r = fn(); save(); return r; } catch (e) { db = load(); throw e; }
}
const me = () => db.users.find(u => u.walletId === sessionStorage.getItem(SESSION));
const userById = id => db.users.find(u => u.walletId === id);
const wallet = id => db.wallets.find(w => w.walletId === id);
const bal = u => wallet(u.walletId).balance;
const credit = (id, c) => { wallet(id).balance += c; };

/* ===== RULES: limits, fees, validation, ledger views ===== */
const tier = () => me().verified ? LIMITS.verified : LIMITS.unverified;
const limit = () => tier().perTx;
function feeFor(type, c, method) {
  if (type === 'send') return tier().sendFee;
  if (type === 'cashout') return tier().cashoutFee;
  if (type === 'cashin') return method === 'Debit/Credit Card' ? Math.round(c * 0.02) : method === 'Over-the-Counter Partner' ? 1500 : 0;
  return 0;
}
function addTx(o) {
  const t = { id: 't' + Date.now() + Math.floor(Math.random() * 1000), ref: 'ASH-' + Date.now().toString(36).toUpperCase() + Math.floor(100 + Math.random() * 900), date: new Date().toISOString(), fee: 0, note: '', fromId: '', toId: '', ...o };
  db.tx.unshift(t); return t;
}
// One ledger record can look different to the sender and the receiver
function myTx() {
  const id = me().walletId;
  return db.tx.filter(t => t.fromId === id || (t.toId === id && !(t.type === 'send' && t.status === 'failed'))).map(t => {
    const mine = t.fromId === id;
    const type = t.type === 'send' && !mine ? 'receive' : t.type;
    const dir = type === 'request' ? 'none' : ['send', 'cashout'].includes(type) ? 'out' : 'in';
    return { ...t, type, dir, fee: type === 'receive' ? 0 : t.fee, mine };
  }).sort((a, b) => b.date.localeCompare(a.date));
}
const spentToday = () => myTx().filter(t => t.dir === 'out' && ['send', 'cashout'].includes(t.type) && ['successful', 'pending'].includes(t.status) && ymd(t.date) === ymd(new Date())).reduce((s, t) => s + t.amount, 0);
// Validates an amount string. spend=true also checks balance and the daily limit.
function checkAmount(str, type, method, spend) {
  if (/^\s*-/.test(str)) return { err: 'Amount cannot be negative.' };
  const c = parseAmt(str);
  if (isNaN(c)) return { err: 'Enter a valid amount (numbers only, up to 2 decimals).' };
  if (c <= 0) return { err: 'Amount must be greater than zero.' };
  if (c > limit()) return { err: 'Your limit per transaction is ' + fmt(limit()) + '.' };
  const fee = feeFor(type, c, method);
  if (spend) {
    if (c + fee > bal(me())) return { err: `Not enough balance. You need ${fmt(c + fee)} but have ${fmt(bal(me()))}.` };
    const left = tier().daily - spentToday();
    if (c > left) return { err: `Daily limit reached. You can still move ${fmt(Math.max(left, 0))} today.` };
  }
  return { c, fee };
}
// Brute-force guard for password and PIN attempts (5 misses = 30 second lock)
const fails = {};
const tooMany = k => fails[k] && fails[k].until > Date.now() ? Math.ceil((fails[k].until - Date.now()) / 1000) : 0;
const miss = k => { const f = fails[k] = fails[k] || { n: 0, until: 0 }; if (++f.n >= 5) { f.until = Date.now() + 30000; f.n = 0; } };
const hit = k => { delete fails[k]; };

/* ===== UI HELPERS: toast, modal, action panel, double-submit protection ===== */
function toast(msg, type = 'info') {
  const d = document.createElement('div');
  d.className = 'toast ' + type; d.textContent = msg;
  $('#toasts').append(d); setTimeout(() => d.remove(), 3800);
}
let lastFocus = null;
function openModal(title, html) {
  lastFocus = document.activeElement;
  $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').hidden = false;
  ($('#modalBody input,#modalBody select,#modalBody button') || $('#modalClose')).focus();
}
function closeModal() {
  if ($('#modal').hidden) return;
  $('#modal').hidden = true; $('#modalBody').innerHTML = '';
  if (lastFocus && lastFocus.isConnected) lastFocus.focus();
}
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// Tablet/laptop: forms open in the left panel. Phone: forms open in a pop-up.
function view(act, title, html) {
  if (wide.matches) {
    closeModal();
    $('#actionTitle').textContent = title; $('#actionBody').innerHTML = html;
    $$('.act').forEach(b => b.classList.toggle('active', b.dataset.act === act));
  } else { $('#actionBody').innerHTML = ''; openModal(title, html); }
}
const resetPanel = () => { $('#actionBody').innerHTML = ''; if (wide.matches) openSend(); };

// F2 double-submit protection: disables the button, shows a loading state, runs once
let processing = false;
function busy(btn, fn, delay = 900) {
  if (!btn || btn.disabled || processing) return;
  const text = btn.textContent;
  processing = true; btn.disabled = true; btn.classList.add('loading'); btn.textContent = 'Processing';
  setTimeout(() => {
    try { if (me() || btn.closest('#authScreen')) fn(); }
    catch (e) { console.error(e); toast('Something went wrong. Nothing was changed.', 'error'); }
    finally {
      processing = false;
      if (btn.isConnected) { btn.disabled = false; btn.classList.remove('loading'); btn.textContent = text; }
    }
  }, delay);
}

/* =====================================================================
   A. USER AUTHENTICATION & PROFILE MANAGEMENT
   ===================================================================== */
/* ----- A1. Registration & login (session lives in sessionStorage) ----- */
function renderLogo() {
  $$('.logo-slot').forEach(s => {
    s.innerHTML = `<img class="logo" src="${LOGO_SRC}" alt="Ashomeri logo">`;
    s.firstChild.onerror = () => { s.innerHTML = LOGO; };
  });
}
$$('.eye[data-eye]').forEach(b => {
  b.innerHTML = EYE;
  b.onclick = () => { const i = $('#' + b.dataset.eye), show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.innerHTML = show ? EYEOFF : EYE; };
});
$$('.tab').forEach(b => b.onclick = () => {
  $$('.tab').forEach(x => x.classList.toggle('active', x === b));
  $('#loginForm').hidden = b.dataset.form !== 'login';
  $('#registerForm').hidden = b.dataset.form !== 'register';
});
let lastActive = Date.now();
function startSession(u) { sessionStorage.setItem(SESSION, u.walletId); lastActive = Date.now(); enterApp(); }

$('#registerForm').onsubmit = e => {
  e.preventDefault();
  const name = clean($('#regName').value), email = $('#regEmail').value.trim().toLowerCase();
  const pass = $('#regPass').value, pin = $('#regPin').value, err = $('#regErr');
  if (name.length < 2 || name.length > 40) { err.textContent = 'Enter your full name (2 to 40 characters).'; return; }
  if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Enter a valid email address.'; return; }
  if (pass.length < 8) { err.textContent = 'Password must be at least 8 characters.'; return; }
  if (pass !== $('#regConfirm').value) { err.textContent = 'Passwords do not match.'; return; }
  if (!/^\d{4,6}$/.test(pin)) { err.textContent = 'PIN must be 4 to 6 digits.'; return; }
  err.textContent = '';
  busy(e.submitter || $('#registerForm button[type=submit]'), () => {
    const user = mutate(() => {
      if (db.users.some(u => u.email === email)) return null;
      const r = () => Math.floor(1000 + Math.random() * 9000);
      let id; do { id = `AS-${r()}-${r()}`; } while (wallet(id) || CONTACTS.some(c => c.walletId === id));
      const u = { name, email, mobile: '', pass: hash(email + ':' + pass), pin: hash(pin), walletId: id, handle: '@' + name.split(' ')[0].toLowerCase().replace(/[^a-z0-9]/g, '') + r() % 100, verified: false, vState: 'unverified', hide: false };
      db.users.push(u); db.wallets.push({ walletId: id, currency: 'PHP', balance: 0 });
      return u;
    });
    if (!user) { err.textContent = 'That email already has an account. Log in instead.'; return; }
    $('#registerForm').reset(); startSession(user);
    toast('Account created. Cash in to get started.', 'success');
  }, 400);
};

$('#loginForm').onsubmit = e => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim().toLowerCase(), pass = $('#loginPass').value, err = $('#loginErr');
  if (!email || !pass) { err.textContent = 'Enter your email and password.'; return; }
  const lock = tooMany('login:' + email);
  if (lock) { err.textContent = `Too many attempts. Try again in ${lock}s.`; return; }
  busy(e.submitter || $('#loginForm button[type=submit]'), () => {
    db = load();
    const u = db.users.find(x => x.email === email && x.pass === hash(email + ':' + pass));
    if (!u) { miss('login:' + email); err.textContent = 'Incorrect email or password.'; return; }
    hit('login:' + email); err.textContent = ''; $('#loginForm').reset();
    startSession(u); toast('Welcome back, ' + u.name, 'success');
  }, 400);
};

function logout(msg) {
  sessionStorage.removeItem(SESSION); closeModal(); $('#actionBody').innerHTML = '';
  $$('form').forEach(f => f.reset());
  $('#app').hidden = true; $('#authScreen').hidden = false;
  toast(typeof msg === 'string' ? msg : 'Logged out');
}
// Protected screens: no session means back to the login screen
const authed = () => { if (me()) return true; if (!$('#app').hidden) logout('Please log in again.'); return false; };
['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
setInterval(() => { if (me() && Date.now() - lastActive > IDLE_MS) logout('Session expired. Please log in again.'); }, 15000);

/* ----- A2. Account profile (display name, mobile, initials, status) ----- */
const badge = () => me().verified ? '<span class="vbadge">✔ Verified</span>' : `<span class="vbadge no">${me().vState === 'pending' ? 'Pending review' : 'Unverified'}</span>`;
$('#profileForm').onsubmit = e => {
  e.preventDefault();
  const n = clean($('#pfName').value), m = $('#pfMobile').value.trim(), err = $('#pfErr');
  if (n.length < 2 || n.length > 40) { err.textContent = 'Display name must be 2 to 40 characters.'; return; }
  if (m && !/^(09|\+639)\d{9}$/.test(m)) { err.textContent = 'Use the format 09xxxxxxxxx.'; return; }
  if (m && db.users.some(u => u.mobile === m && u.walletId !== me().walletId)) { err.textContent = 'That mobile number is already used.'; return; }
  err.textContent = '';
  mutate(() => { const u = me(); u.name = n; u.mobile = m; });
  renderAll(); toast('Profile saved', 'success');
};

/* ----- A3. Verification (simulated) and PIN confirmation (review step) ----- */
function openVerify() {
  const L = LIMITS.unverified, V = LIMITS.verified, p = c => fmt(c).replace('.00', ''), fee = c => c ? p(c) : 'Free';
  const info = `<dl class="rows"><dt></dt><dd>Unverified / Verified</dd><dt>Per transaction</dt><dd>${p(L.perTx)} / ${p(V.perTx)}</dd><dt>Per day</dt><dd>${p(L.daily)} / ${p(V.daily)}</dd><dt>Send fee</dt><dd>${fee(L.sendFee)} / ${fee(V.sendFee)}</dd><dt>Cash out fee</dt><dd>${fee(L.cashoutFee)} / ${fee(V.cashoutFee)}</dd></dl><hr>`;
  const u = me();
  let body;
  if (u.verified) body = '<p>Your account is verified.</p>';
  else if (u.vState === 'pending') body = '<p>Your submission is being reviewed.</p>';
  else body = `<form id="vForm" novalidate><label for="vName">Full name</label><input id="vName" value="${esc(u.name)}"><label for="vId">ID type</label><select id="vId"><option>National ID</option><option>School ID</option><option>Passport</option><option>Driver's License</option></select><label><input type="checkbox" id="vAgree"> I confirm my details are correct.</label>${ERR('vErr')}<button class="btn primary wide" type="submit">Submit</button></form>`;
  openModal('Account verification', info + body);
  if ($('#vForm')) $('#vForm').onsubmit = e => {
    e.preventDefault();
    if (clean($('#vName').value).length < 2) { $('#vErr').textContent = 'Enter your full name.'; return; }
    if (!$('#vAgree').checked) { $('#vErr').textContent = 'Tick the box to continue.'; return; }
    mutate(() => { me().vState = 'pending'; });
    renderAll(); openVerify(); setTimeout(finishVerify, 2500);
  };
}
function finishVerify() {
  if (!me() || me().vState !== 'pending') return;
  mutate(() => { const u = me(); u.vState = 'verified'; u.verified = true; });
  renderAll(); resetPanel(); toast('Account verified. Higher limits unlocked.', 'success');
}
// Review step shared by Send, Cash Out, Cash In and Pay request. PIN is asked before money moves.
function review(act, title, rows, onOk, back, noPin) {
  view(act, title, `<dl class="rows">${rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>
    ${noPin ? '' : '<label for="pinIn">Transaction PIN</label><input id="pinIn" type="password" inputmode="numeric" maxlength="6" autocomplete="off">'}
    ${ERR('pinErr')}
    <div class="row"><button class="btn" id="bBack" type="button">Back</button><button class="btn primary" id="bOk" type="button">Confirm</button></div>`);
  $('#bBack').onclick = back;
  $('#bOk').onclick = function () {
    if (!noPin) {
      const k = 'pin:' + me().walletId, lock = tooMany(k);
      if (lock) { $('#pinErr').textContent = `Too many attempts. Try again in ${lock}s.`; return; }
      if (hash($('#pinIn').value) !== me().pin) { miss(k); $('#pinErr').textContent = 'Incorrect PIN.'; return; }
      hit(k);
    }
    busy(this, onOk);
  };
}
function done(t, msg, type = 'success') { renderAll(); resetPanel(); closeModal(); showReceipt(t.id); toast(msg, type); }

/* =====================================================================
   B. WALLET DASHBOARD
   ===================================================================== */
/* ----- B0. Navigation between Home / Activity / Discover / Wallet / Profile ----- */
function showTab(name) {
  if (!authed()) return;
  $('#app').dataset.tab = name;
  $$('.nav button').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
  renderTx();
  if (name === 'wallet') renderQR($('#qrInline'), 170);
  window.scrollTo(0, 0);
}
$$('.nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
function enterApp() {
  $('#authScreen').hidden = true; $('#app').hidden = false;
  ['txSearch', 'txType', 'txStatus', 'txDate'].forEach(id => $('#' + id).value = '');
  renderAll(); showTab('home'); resetPanel();
  if (me().vState === 'pending') setTimeout(finishVerify, 1500);
}
wide.addEventListener('change', () => { if (me()) { closeModal(); resetPanel(); showTab($('#app').dataset.tab); } });

/* ----- B1. Balance overview (balance, PHP currency, wallet ID) + summary ----- */
function renderSummary() {
  const month = ymd(new Date()).slice(0, 7), all = myTx(), hide = me().hide;
  const total = dir => all.filter(t => t.dir === dir && t.status === 'successful' && t.type !== 'refund' && ymd(t.date).startsWith(month)).reduce((s, t) => s + t.amount + (dir === 'out' ? t.fee : 0), 0);
  const pending = all.filter(t => t.status === 'pending'), money = c => hide ? '₱ ••••' : fmt(c);
  $('#summary').innerHTML = [
    ['in', '↙', 'Money in', 'This month', total('in')],
    ['out', '↗', 'Money out', 'This month', total('out')],
    ['none', '…', 'Pending', pending.length + (pending.length === 1 ? ' item' : ' items'), pending.reduce((s, t) => s + t.amount, 0)]
  ].map(r => `<div class="sum"><span class="ico ${r[0]}" aria-hidden="true">${r[1]}</span><div><b>${r[2]}</b><small>${r[3]}</small></div><b>${money(r[4])}</b></div>`).join('');
}
function renderAll() {
  const u = me(); if (!u) return;
  $('#helloName').textContent = u.name.split(' ')[0];
  $('#balanceText').textContent = u.hide ? '₱ ••••••' : fmt(bal(u));
  $('#toggleBalance').innerHTML = u.hide ? EYEOFF : EYE;
  $('#toggleBalance').setAttribute('aria-pressed', u.hide ? 'true' : 'false');
  $$('.badge-slot').forEach(s => s.innerHTML = badge());
  $('.bal-id').innerHTML = `Wallet ID <span id="walletIdText">${esc(u.walletId)}</span> · PHP ₱`;
  renderSummary(); renderTx();
  $('#walletInfo').innerHTML = [['Name', esc(u.name)], ['Wallet ID', u.walletId], ['Handle', esc(u.handle)], ['Email', esc(u.email)], ['Currency', 'Philippine Peso (PHP ₱)'], ['Status', u.verified ? 'Verified' : 'Unverified'], ['Per transaction', fmt(limit())], ['Per day', fmt(tier().daily)], ['Send fee', fmt(feeFor('send', 0))]].map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('');
  $('#avatar').textContent = u.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  if (!$('#profileForm').contains(document.activeElement)) { $('#pfName').value = u.name; $('#pfMobile').value = u.mobile; $('#pfEmail').value = u.email; }
}
$('#toggleBalance').onclick = () => { mutate(() => { const u = me(); u.hide = !u.hide; }); renderAll(); };

/* =====================================================================
   C. PEER-TO-PEER (P2P) SEND & RECEIVE
   ===================================================================== */
/* ----- C1. Recipient lookup by wallet ID, email, handle, mobile or name ----- */
const people = () => [...db.users.filter(u => u.walletId !== me().walletId), ...CONTACTS];
const norm = q => String(q).trim().toLowerCase();
const findPerson = q => norm(q) && people().find(p => [p.name, p.walletId, p.handle, p.mobile, p.email].some(v => v && v.toLowerCase() === norm(q)));
const isSelf = q => { const u = me(); return !!norm(q) && [u.name, u.walletId, u.handle, u.mobile, u.email].some(v => v && v.toLowerCase() === norm(q)); };
const peopleList = () => `<datalist id="peopleList">${people().map(p => `<option value="${esc(p.walletId)}">${esc(p.name)}</option>`).join('')}</datalist>`;
const label = p => `${p.name} (${p.walletId})`;
// Shows who the typed text points to, before anything is sent
function lookup(inputSel, outSel) {
  const i = $(inputSel), o = $(outSel);
  const upd = () => {
    const v = i.value, p = findPerson(v);
    o.className = 'lookup' + (p || !norm(v) ? '' : ' bad');
    o.textContent = !norm(v) ? '' : p ? `✔ ${p.name} · ${p.walletId} · ${p.handle}` : isSelf(v) ? 'You cannot use your own account.' : 'No account found yet. Type the full ID, @handle, email or mobile.';
  };
  i.addEventListener('input', upd); upd();
}
/* ----- C2. Transfer execution: atomic debit + credit in one saved change ----- */
function payCore(to, amount, fee, note) {            // call inside mutate()
  const u = me(), base = { type: 'send', fromId: u.walletId, toId: to.walletId, from: label(u), to: label(to), amount, fee, note };
  const real = userById(to.walletId);
  if (!real && !CONTACTS.some(c => c.walletId === to.walletId)) return addTx({ ...base, status: 'failed', note: 'Recipient no longer exists' });
  if (bal(u) < amount + fee) return addTx({ ...base, status: 'failed' });
  credit(u.walletId, -(amount + fee));
  if (real) credit(real.walletId, amount);
  return addTx({ ...base, status: 'successful' });
}
const pay = (to, amount, fee, note) => mutate(() => payCore(to, amount, fee, note));
function openSend(prefill = '', amt = '', note = '') {
  view('send', 'Send money', `<form id="sendForm" novalidate>
    <label for="sTo">Send to (wallet ID, email, @handle, mobile or name)</label><input id="sTo" list="peopleList" value="${esc(prefill)}" autocomplete="off">${peopleList()}
    <p class="lookup" id="sLookup" aria-live="polite"></p>
    <label for="sAmt">Amount (₱)</label><input id="sAmt" inputmode="decimal" placeholder="0.00" value="${esc(amt)}">
    <label for="sNote">Message (optional)</label><input id="sNote" maxlength="80" value="${esc(note)}">
    ${ERR('sErr')}<button class="btn primary wide" type="submit">Next</button></form>`);
  lookup('#sTo', '#sLookup');
  $('#sendForm').onsubmit = e => {
    e.preventDefault();
    const q = $('#sTo').value, raw = $('#sAmt').value, msg = clean($('#sNote').value);
    const to = findPerson(q), a = checkAmount(raw, 'send', '', true), err = $('#sErr');
    if (!to) { err.textContent = isSelf(q) ? 'You cannot send money to yourself.' : 'No account found. Check the details and try again.'; return; }
    if (a.err) { err.textContent = a.err; return; }
    review('send', 'Confirm payment', [['To', esc(to.name)], ['Wallet ID', esc(to.walletId)], ['Handle', esc(to.handle)], ['Amount', fmt(a.c)], ['Fee', fmt(a.fee)], ['Total', fmt(a.c + a.fee)], ['Message', esc(msg || 'None')]], () => {
      const t = pay(to, a.c, a.fee, msg);
      done(t, t.status === 'failed' ? 'Payment failed: not enough balance' : 'Money sent', t.status === 'failed' ? 'error' : 'success');
    }, () => openSend(q, raw, msg));
  };
}
/* ----- C3. Receive screen: wallet ID, handle and a generated QR code ----- */
const details = () => { const u = me(); return `<dl class="rows"><dt>Name</dt><dd>${esc(u.name)}</dd><dt>Wallet ID</dt><dd>${esc(u.walletId)}</dd><dt>Handle</dt><dd>${esc(u.handle)}</dd></dl>`; };
function renderQR(el, size) {
  el.innerHTML = '';
  if (typeof QRCode === 'undefined') { el.textContent = 'QR code unavailable. Check your connection.'; return; }
  const u = me();
  try { new QRCode(el, { text: JSON.stringify({ app: 'Ashomeri', name: u.name, id: u.walletId, handle: u.handle }), width: size, height: size, colorDark: '#24504d', colorLight: '#ffffff' }); }
  catch (e) { el.textContent = 'QR code could not be created.'; }
}
function openReceive() {
  view('receive', 'Receive money', `<p class="muted">Share these details or let the sender scan this QR code. Your balance changes only when a payment arrives.</p><div class="center"><div class="qrbox" id="qrView"></div></div>${details()}<button class="btn primary wide" data-act="copyinfo" type="button">Share payment info</button>`);
  renderQR($('#qrView'), 170);
}
function openQR() {
  view('qr', 'My QR code', `<p class="muted">Let the sender scan this to pay you.</p><div class="center"><div class="qrbox" id="qrView"></div></div><button class="btn primary wide" data-act="copyinfo" type="button">Share payment info</button>`);
  renderQR($('#qrView'), 190);
}
function copyInfo() {
  const u = me(), text = `Pay ${u.name} | Wallet ID ${u.walletId} | ${u.handle}`;
  if (navigator.share) { navigator.share({ title: 'My Ashomeri wallet', text }).catch(() => {}); return; }
  const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); toast(ok ? 'Payment info copied' : 'Copy failed', ok ? 'success' : 'error'); };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Payment info copied', 'success')).catch(fallback); else fallback();
}
function openScan() {
  openModal('Scan QR', `<p class="muted">Upload an image of an Ashomeri QR code.</p><br><input id="qrFile" type="file" accept="image/*" aria-label="QR image">${ERR('qrErr')}`);
  $('#qrFile').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
      const r = typeof jsQR === 'function' ? jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height) : null;
      if (!r) { $('#qrErr').textContent = typeof jsQR === 'function' ? 'No QR code found in that image.' : 'QR reader unavailable. Check your connection.'; return; }
      try { const p = JSON.parse(r.data); if (p.app !== 'Ashomeri') throw 0; closeModal(); showTab('home'); openSend(p.id); }
      catch (x) { $('#qrErr').textContent = 'This is not an Ashomeri QR code.'; }
    };
    img.onerror = () => { $('#qrErr').textContent = 'Could not read that image.'; };
    img.src = URL.createObjectURL(f);
  };
}
/* ----- C4. Request money + paying a request someone sent you ----- */
function openRequest() {
  view('request', 'Request money', `<form id="rqForm" novalidate>
    <label for="rqTo">Request from (wallet ID, email, @handle, mobile or name)</label><input id="rqTo" list="peopleList" autocomplete="off">${peopleList()}
    <p class="lookup" id="rqLookup" aria-live="polite"></p>
    <label for="rqAmt">Amount (₱)</label><input id="rqAmt" inputmode="decimal" placeholder="0.00">
    <label for="rqNote">Message (optional)</label><input id="rqNote" maxlength="80">
    ${ERR('rqErr')}<button class="btn primary wide" type="submit">Send request</button></form>`);
  lookup('#rqTo', '#rqLookup');
  $('#rqForm').onsubmit = e => {
    e.preventDefault();
    const q = $('#rqTo').value, to = findPerson(q), a = checkAmount($('#rqAmt').value, 'request'), note = clean($('#rqNote').value);
    if (!to) { $('#rqErr').textContent = isSelf(q) ? 'You cannot request money from yourself.' : 'No account found. Check the details and try again.'; return; }
    if (a.err) { $('#rqErr').textContent = a.err; return; }
    busy(e.submitter || $('#rqForm button[type=submit]'), () => {
      const t = mutate(() => { const u = me(), extra = userById(to.walletId) ? {} : { due: Date.now() + 15000, reply: to.reply };
        return addTx({ type: 'request', fromId: u.walletId, toId: to.walletId, from: label(u), to: label(to), amount: a.c, status: 'pending', note, ...extra }); });
      done(t, 'Request sent', 'pending');
    }, 500);
  };
}
function payRequest(t) {
  const to = userById(t.fromId);
  if (!to) return toast('That account no longer exists', 'error');
  const a = checkAmount(String(t.amount / 100), 'send', '', true);
  if (a.err) return toast(a.err, 'error');
  closeModal();
  review('send', 'Pay request', [['To', esc(to.name)], ['Amount', fmt(a.c)], ['Fee', fmt(a.fee)], ['Total', fmt(a.c + a.fee)]], () => {
    const p = mutate(() => {                          // pay + mark the request accepted in one saved change
      const req = db.tx.find(x => x.id === t.id);
      if (!req || req.status !== 'pending') return null;
      const r = payCore(to, a.c, a.fee, 'Payment for request ' + t.ref);
      if (r.status === 'successful') req.status = 'accepted';
      return r;
    });
    if (!p) { closeModal(); resetPanel(); toast('That request is no longer pending', 'warning'); return; }
    done(p, p.status === 'successful' ? 'Request paid' : 'Payment failed', p.status === 'successful' ? 'success' : 'error');
  }, () => { closeModal(); resetPanel(); });
}

/* =====================================================================
   D. CASH-IN & CASH-OUT WORKFLOWS
   ===================================================================== */
/* ----- D1. Cash-in (top-up) with fee/amount breakdown ----- */
function openCashIn() {
  view('cashin', 'Cash in', `<form id="ciForm" novalidate>
    <label for="ciAmt">Amount (₱)</label><input id="ciAmt" inputmode="decimal" placeholder="0.00">
    <label for="ciMethod">Funding source</label><select id="ciMethod"><option>Linked Bank Account</option><option>Debit/Credit Card</option><option>Over-the-Counter Partner</option></select>
    <p class="muted small">Bank is free, card is 2%, over-the-counter is ₱ 15.00.</p>
    ${ERR('ciErr')}<button class="btn primary wide" type="submit">Next</button></form>`);
  $('#ciForm').onsubmit = e => {
    e.preventDefault();
    const m = $('#ciMethod').value, a = checkAmount($('#ciAmt').value, 'cashin', m);
    if (a.err) { $('#ciErr').textContent = a.err; return; }
    review('cashin', 'Confirm cash in', [['Source', m], ['You receive', fmt(a.c)], ['Fee (paid at source)', fmt(a.fee)], ['Total to pay', fmt(a.c + a.fee)]], () => {
      const t = mutate(() => { const u = me(); credit(u.walletId, a.c); return addTx({ type: 'cashin', toId: u.walletId, from: m, to: label(u), amount: a.c, fee: a.fee, status: 'successful' }); });
      done(t, 'Cash in successful');
    }, openCashIn, true);
  };
}
/* ----- D2. Cash-out (withdrawal) with estimated status: Completed or Pending ----- */
function openCashOut() {
  view('cashout', 'Cash out', `<form id="coForm" novalidate>
    <label for="coAmt">Amount (₱)</label><input id="coAmt" inputmode="decimal" placeholder="0.00">
    <label for="coMethod">Withdraw to</label><select id="coMethod"><option>Bank Transfer</option><option>Over-the-Counter Partner</option><option>E-Wallet Transfer</option></select>
    <label for="coName">Account name</label><input id="coName" maxlength="60">
    <label for="coNo">Account number</label><input id="coNo" inputmode="numeric" maxlength="20">
    <p class="muted small">Fee: ${fmt(feeFor('cashout', 0))}. E-wallet transfers complete instantly. Bank and over-the-counter stay Pending for about 20 seconds in this demo.</p>
    ${ERR('coErr')}<button class="btn primary wide" type="submit">Next</button></form>`);
  $('#coForm').onsubmit = e => {
    e.preventDefault();
    const a = checkAmount($('#coAmt').value, 'cashout', '', true), m = $('#coMethod').value, n = clean($('#coName').value), no = $('#coNo').value.trim(), err = $('#coErr');
    if (a.err) { err.textContent = a.err; return; }
    if (n.length < 2) { err.textContent = 'Enter the account name.'; return; }
    if (!/^\d{6,20}$/.test(no)) { err.textContent = 'Account number must be 6 to 20 digits.'; return; }
    const instant = m === 'E-Wallet Transfer';
    review('cashout', 'Confirm cash out', [['Method', m], ['Account', esc(n) + ' ••••' + no.slice(-4)], ['Amount', fmt(a.c)], ['Fee', fmt(a.fee)], ['Total', fmt(a.c + a.fee)], ['Estimated status', instant ? 'Completed instantly' : 'Pending, then Completed']], () => {
      const t = mutate(() => {
        const u = me();
        if (bal(u) < a.c + a.fee) return null;
        credit(u.walletId, -(a.c + a.fee));           // held once; returned if rejected or cancelled
        return addTx({ type: 'cashout', fromId: u.walletId, from: label(u), to: `${m}: ${n} (••••${no.slice(-4)})`, amount: a.c, fee: a.fee, status: instant ? 'successful' : 'pending', ...(instant ? {} : { due: Date.now() + 20000, reply: no.endsWith('0000') ? 'rejected' : 'successful' }) });
      });
      if (!t) { resetPanel(); closeModal(); toast('Not enough balance', 'error'); return; }
      done(t, instant ? 'Cash out completed' : 'Cash out is processing', instant ? 'success' : 'pending');
    }, openCashOut);
  };
}
/* ----- D3. Pending items: only Pending records change. Reversals are NEW ledger entries. ----- */
function settle(id, status) {
  const t = mutate(() => {
    const t = db.tx.find(x => x.id === id);
    if (!t || t.status !== 'pending') return null;     // completed records are never edited
    t.status = status;
    if (t.type === 'cashout' && status !== 'successful') {
      const u = userById(t.fromId);
      if (u) { credit(u.walletId, t.amount + t.fee); addTx({ type: 'refund', toId: u.walletId, from: 'Ashomeri', to: label(u), amount: t.amount + t.fee, status: 'successful', note: 'Refund for ' + t.ref }); }
    }
    if (t.type === 'request' && status === 'accepted') {   // built-in contact paid
      const u = userById(t.fromId);
      if (u) { credit(u.walletId, t.amount); addTx({ type: 'send', fromId: t.toId, toId: u.walletId, from: t.to, to: label(u), amount: t.amount, status: 'successful', note: 'Payment for request ' + t.ref }); }
    }
    return t;
  });
  if (t && me()) { renderAll(); if (t.fromId === me().walletId) toast(`${LABEL[t.type]} ${t.ref}: ${STATUS[status] || status}`, ['successful', 'accepted'].includes(status) ? 'success' : 'warning'); }
}
setInterval(() => db.tx.filter(t => t.status === 'pending' && t.due && t.due <= Date.now()).forEach(t => settle(t.id, t.reply)), 1000);

/* =====================================================================
   E. TRANSACTION HISTORY & DIGITAL RECEIPTS
   ===================================================================== */
/* ----- E1. Ledger (newest first) + B3 recent preview: latest 5 with a link to full history ----- */
function row(t) {
  const sign = t.dir === 'out' ? '−' : t.dir === 'in' ? '+' : '';
  const who = t.dir === 'out' || (t.type === 'request' && t.mine) ? 'to ' + t.to : 'from ' + t.from;
  const time = new Date(t.date).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  return `<button class="tx" data-id="${t.id}" type="button"><span class="tx-row"><span class="ico ${t.dir}" aria-hidden="true">${ICON[t.type]}</span><span class="tx-main"><b>${LABEL[t.type]}</b><small>${time}</small></span><span class="tx-amt"><b class="${t.dir}">${sign}${fmt(t.amount)}</b><small>${esc(who.replace(/ \(AS-[\d-]+\)/, ''))}</small><span class="pill ${t.status}">${STATUS[t.status] || t.status}</span></span></span>${t.note ? `<span class="bubble">${esc(t.note)}</span>` : ''}</button>`;
}
function renderTx() {
  const home = $('#app').dataset.tab === 'home', all = myTx();
  const q = norm($('#txSearch').value), ty = $('#txType').value, st = $('#txStatus').value, dt = $('#txDate').value;
  const list = home ? all.slice(0, 5) : all.filter(t => (!ty || t.type === ty) && (!st || t.status === st) && (!dt || ymd(t.date) === dt) &&
    (!q || [t.ref, t.from, t.to, t.note, LABEL[t.type], STATUS[t.status], fdate(t.date), fmt(t.amount)].join(' ').toLowerCase().includes(q)));
  const today = new Date().toDateString();
  let last = '';
  const items = list.map(t => {
    const d = new Date(t.date), key = d.toDateString();
    const head = key === last ? '' : `<p class="day">${key === today ? 'Today' : d.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>`;
    last = key; return head + row(t);
  }).join('');
  $('#txList').innerHTML = (home ? '<h3 class="pane-title">Recent activity</h3>' : '') +
    (items || `<p class="empty">${all.length ? 'No transactions match your filters.' : 'No transactions yet. Cash in to get started.'}</p>`) +
    (home && all.length ? `<button class="link viewall" data-act="history" type="button">View all transactions (${all.length})</button>` : '');
}
/* ----- E2. Search & filter controls: type, status, date, keyword ----- */
$('#txStatus').innerHTML = '<option value="">All statuses</option>' + Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('.filters').insertAdjacentHTML('beforeend', '<input id="txDate" type="date" aria-label="Filter by date">');
['txSearch', 'txType', 'txStatus', 'txDate'].forEach(id => { $('#' + id).addEventListener('input', renderTx); $('#' + id).addEventListener('change', renderTx); });
/* ----- E3. Receipt detail view: reference ID, date/time, fee, net amount, status ----- */
function showReceipt(id) {
  const t = myTx().find(x => x.id === id); if (!t) return;
  const out = t.dir === 'out', rq = t.type === 'request';
  const rows = [['Type', LABEL[t.type]], [rq ? 'Requested by' : 'From', esc(t.from)], [rq ? 'Requested from' : 'To', esc(t.to)], ['Amount', fmt(t.amount)]];
  if (!rq) rows.push(['Fee', fmt(t.fee)], [`Net amount (${out ? 'deducted' : 'credited'})`, fmt(out ? t.amount + t.fee : t.amount)]);
  rows.push(['Date & time', fdate(t.date)], ['Reference ID', esc(t.ref)], ['Message', esc(t.note || 'None')]);
  let acts = '';
  if (t.status === 'pending' && t.type === 'cashout') acts = '<button class="btn danger" data-do="cancelled" type="button">Cancel cash out</button>';
  if (t.status === 'pending' && rq) acts = t.mine ? '<button class="btn danger" data-do="cancelled" type="button">Cancel request</button>' : '<button class="btn primary" data-do="pay" type="button">Pay</button><button class="btn danger" data-do="declined" type="button">Decline</button>';
  openModal('Receipt', `<div class="receipt"><div class="r-head"><span class="logo-slot"></span><b>Ashomeri</b></div>
    <div class="r-status"><span class="pill big ${t.status}">${STATUS[t.status] || t.status}</span><h3>${fmt(t.amount)}</h3></div>
    <dl class="rows">${rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl></div>
    <div class="row noprint">${acts}<button class="btn" id="prBtn" type="button">Print / Save</button><button class="btn" id="clBtn" type="button">Close</button></div>`);
  renderLogo();
  $('#prBtn').onclick = () => window.print(); $('#clBtn').onclick = closeModal;
  $$('[data-do]').forEach(b => b.onclick = () => {
    if (b.dataset.do === 'pay') return payRequest(t);
    settle(t.id, b.dataset.do); showReceipt(t.id);
  });
}

/* =====================================================================
   F. VALIDATION, EDGE CASES & SAFETY GUARDRAILS
   (amount/balance/limit checks: checkAmount | double-submit: busy | empty states: renderTx)
   ===================================================================== */
/* ----- F1. Events: every protected action checks the session first ----- */
const ACTIONS = {
  send: () => openSend(), receive: openReceive, request: openRequest, cashin: openCashIn, cashout: openCashOut,
  qr: openQR, scan: openScan, verify: openVerify, copyinfo: copyInfo, logout,
  history: () => showTab('activity'),
  delete: () => {
    openModal('Delete account', '<p>This permanently deletes your account and balance. Your past transactions stay in the ledger.</p><div class="row"><button class="btn" id="dNo" type="button">Cancel</button><button class="btn danger" id="dYes" type="button">Delete account</button></div>');
    $('#dNo').onclick = closeModal;
    $('#dYes').onclick = () => {
      const id = me().walletId;
      mutate(() => { db.users = db.users.filter(u => u.walletId !== id); db.wallets = db.wallets.filter(w => w.walletId !== id); db.tx.forEach(t => { if (t.status === 'pending' && (t.fromId === id || t.toId === id)) t.status = 'cancelled'; }); });
      logout('Account deleted');
    };
  }
};
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a && ACTIONS[a.dataset.act]) { if (authed()) ACTIONS[a.dataset.act](); return; }
  const r = e.target.closest('.tx');
  if (r && authed()) showReceipt(r.dataset.id);
});
/* ----- F2. Network / storage / unexpected errors are handled gracefully ----- */
window.addEventListener('error', () => toast('Something went wrong. Please try again.', 'error'));
window.addEventListener('unhandledrejection', () => toast('Something went wrong. Please try again.', 'error'));
window.addEventListener('offline', () => toast('You are offline. QR tools may not load.', 'warning'));
window.addEventListener('storage', e => {            // another tab changed the data
  if (e.key !== KEY) return;
  db = load();
  if (me()) renderAll(); else if (!$('#app').hidden) logout('This account changed in another tab. Please log in again.');
});
$$('.err').forEach(p => p.setAttribute('role', 'alert'));

/* ===== START ===== */
renderLogo();
if (me()) enterApp(); else $('#authScreen').hidden = false;

/* =====================================================================
   EXTRAS: Christmas decor (lights + snow) and background music
   ===================================================================== */
(function () {
  const card = $('.balance');
  if (!card || card.querySelector('.lights')) return;
  const lights = document.createElement('div');
  lights.className = 'lights'; lights.setAttribute('aria-hidden', 'true');
  lights.innerHTML = '<i></i>'.repeat(12);
  card.prepend(lights);
  const snow = document.createElement('div');
  snow.className = 'snow'; snow.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 16; i++) {
    const f = document.createElement('span');
    f.style.cssText = `left:${Math.random() * 100}%;--s:${3 + Math.random() * 3}px;--dx:${Math.round(Math.random() * 30 - 15)}px;animation-duration:${6 + Math.random() * 7}s;animation-delay:${-Math.random() * 10}s`;
    snow.append(f);
  }
  card.append(snow);
})();

const bgm = $('#bgm'), musicBtn = $('#musicBtn');
const NOTE = '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>';
const ICON_ON = `<svg viewBox="0 0 24 24" aria-hidden="true">${NOTE}</svg>`;
const ICON_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true">${NOTE}<path d="M3 3l18 18"/></svg>`;
function paintMusic() {
  const on = !!bgm && !bgm.paused;
  musicBtn.innerHTML = on ? ICON_ON : ICON_OFF;
  musicBtn.classList.toggle('on', on);
  musicBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  musicBtn.setAttribute('aria-label', on ? 'Turn music off' : 'Turn music on');
}
async function playMusic(manual) {
  if (!bgm) return;
  try { bgm.volume = 0.4; await bgm.play(); localStorage.setItem(MUSIC_KEY, 'on'); }
  catch (err) { if (manual) toast('Music could not play. Check that music.mp3 is in the project folder.', 'error'); }
  paintMusic();
}
function stopMusic() { bgm.pause(); localStorage.setItem(MUSIC_KEY, 'off'); paintMusic(); }
musicBtn.addEventListener('click', () => { if (!bgm || bgm.paused) playMusic(true); else stopMusic(); });
// Start after login, stop after logout
new MutationObserver(() => {
  if ($('#app').hidden) { if (bgm) bgm.pause(); paintMusic(); }
  else if (localStorage.getItem(MUSIC_KEY) !== 'off') playMusic(false);
}).observe($('#app'), { attributes: true, attributeFilter: ['hidden'] });
if (bgm) { bgm.addEventListener('play', paintMusic); bgm.addEventListener('pause', paintMusic); }
paintMusic();
