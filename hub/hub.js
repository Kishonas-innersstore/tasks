// Main Hub page: morning reports, stock transfer jobs, purchase orders (staff) and the PO review (Shibi, Devi).
// It talks only to the Main Hub Apps Script app; PINs and the Telegram token stay there.
const API_URL = 'https://script.google.com/macros/s/AKfycbzVMnv8KOXD_b8ndfn8ZhsOzqe5MEUaoXbQtKEQyG9mJ6z6B5Z4a6FnV8qufM33kn4HNw/exec';

async function api(action, data) {
  let res;
  try {
    res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                                 body: JSON.stringify(Object.assign({ action }, data || {})) });
  } catch (e) { throw new Error('No internet connection, or the hub could not be reached. Try again.'); }
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('The hub sent an unexpected answer. Try again.'); }
  if (!j.ok) throw new Error(j.error || 'Something went wrong.');
  return j.data;
}

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keep = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const tab = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
};
const COLOURS = ['#B5136B', '#0E8C86', '#C46A00', '#3B2A85', '#7B2D8E', '#D1452F', '#1F7A3A', '#9C1F4E'];
function avatar(name) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="av" style="--av:${COLOURS[h % COLOURS.length]}">${esc(String(name).charAt(0).toUpperCase())}</span>`;
}
let toastTimer;
function toast(msg, bad) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast ' + (bad ? 'err' : 'good'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, bad ? 6000 : 3000);
}
const fail = e => toast(e && e.message || String(e), true);
async function busy(btn, label, fn) {
  const old = btn.innerHTML; btn.disabled = true; btn.textContent = label;
  try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = old; }
}
const sum = o => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);
const n = v => Number(v || 0).toLocaleString('en-IN');

let INIT = null;
const me = () => keep.get('hubStaff');
const myRoles = () => ((INIT && INIT.staff.find(s => s.name === me())) || { roles: [] }).roles;
const can = r => myRoles().indexOf(r) >= 0;

function setHead(title, backTo) {
  $('title').textContent = title;
  document.title = title + ' — Main Hub';
  $('back').hidden = !backTo;
  $('back').onclick = () => { location.hash = backTo; };
  const admin = tab.get('hubAdmin');
  const who = /^#review/.test(location.hash) ? admin : me();
  $('who').hidden = !who;
  $('who').textContent = who ? who + ' · Change' : '';
  $('who').onclick = () => {
    if (/^#review/.test(location.hash)) { tab.del('hubAdmin'); tab.del('hubPin'); }
    else keep.del('hubStaff');
    route();
  };
}
let lastHtml = '';
// refresh = true: an automatic refresh; it keeps the scroll position and redraws only if something changed.
const view = (html, refresh) => {
  if (refresh && html === lastHtml) return false;
  lastHtml = html;
  const y = window.scrollY;
  $('view').innerHTML = html;
  window.scrollTo(0, refresh ? y : 0);
  return true;
};
function every(fn) {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(fn, (INIT.refreshSeconds || 30) * 1000);
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

let refreshTimer = null;
async function route() {
  clearInterval(refreshTimer); refreshTimer = null;
  const h = location.hash || '#home';
  try {
    if (!INIT) INIT = await api('init');
    if (/^#review/.test(h)) return await reviewRoute(h.slice(8));
    if (h === '#smu') return await smuView();
    if (!me() || !INIT.staff.some(s => s.name === me())) return pickName();
    if (h.startsWith('#tr-')) return await transferView(h.slice(4));
    if (h.startsWith('#po-')) return await poView(h.slice(4));
    return await home();
  } catch (e) {
    setHead('Main Hub');
    view(`<div class="note">${esc(e.message)}</div><button class="btn" onclick="route()">Try again</button>`);
  }
}
window.addEventListener('hashchange', route);
document.addEventListener('DOMContentLoaded', route);

function pickName() {
  setHead('Who is working?');
  view(`<p class="sub" style="margin-bottom:12px">Tap your name. The hub remembers it on this device.</p>
    <div class="names">${INIT.staff.map(s => `<button data-n="${esc(s.name)}">${avatar(s.name)}<span>${esc(s.name)}</span></button>`).join('')}</div>`);
  $('view').querySelectorAll('[data-n]').forEach(b => b.onclick = () => { keep.set('hubStaff', b.dataset.n); route(); });
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

const PO_STATUS = { Draft: ['wait', 'Draft'], Sent: ['sent', 'With Shibi & Devi'], Open: ['open', 'Finalised'] };
const TR_STATUS = { Open: ['wait', 'Waiting'], Taken: ['go', 'In progress'], Done: ['done', 'Done'] };

async function home(refresh) {
  if (!refresh) setHead('Main Hub');
  const d = await api('home');
  const allIn = d.uploads.every(u => u.done);
  const ups = d.uploads.map(u => `
    <div class="up ${u.done ? 'done' : ''}">
      <b>${esc(u.location)}</b>
      <span class="sub">${u.done ? `Uploaded by ${esc(u.by)} · ${n(u.lines)} lines · ${n(u.pcs)} pcs` : 'Current Stock report not uploaded yet'}</span>
      ${u.note ? `<span class="warn">${esc(u.note)}</span>` : ''}
      ${can('Upload') ? `<label class="btn sm ${u.done ? 'ghost' : ''}">${u.done ? 'Upload again' : 'Upload report'}
        <input type="file" accept=".xls,.xlsx,.csv" data-loc="${esc(u.location)}" aria-label="Current Stock report for ${esc(u.location)}"></label>` : ''}
    </div>`).join('');

  let runLine = '';
  if (d.ranToday) runLine = `<div class="good">Today's jobs are ready (${esc(d.lastRun.id)}).</div>`;
  else if (allIn) runLine = `<div class="note">All reports are in. <button class="btn sm" id="run">Make today's jobs</button></div>`;
  else runLine = `<p class="sub">Jobs are made once all ${d.uploads.length} reports are uploaded.</p>`;

  const trs = d.transfers.length ? d.transfers.map(t => {
    const [c, l] = TR_STATUS[t.status] || ['wait', t.status];
    return `<button class="job" data-go="#tr-${esc(t.id)}"><span class="t">${esc(t.from)} → ${esc(t.to)}</span>
      <span class="chip ${c}">${l}</span><span class="m">${n(t.lines)} lines · ${n(t.pcs)} pcs${t.takenBy ? ' · ' + esc(t.takenBy) : ''}${t.transferNo ? ' · No. ' + esc(t.transferNo) : ''}</span></button>`;
  }).join('') : '<div class="empty">No stock transfers today.</div>';

  const groups = {};
  d.pos.forEach(p => (groups[p.brand] = groups[p.brand] || []).push(p));
  const isPO = can('PO');
  const pos = Object.keys(groups).sort().map(b => {
    const list = groups[b];
    return `<h2 style="margin-top:16px">${esc(b)} <small>${list.length} PO${list.length > 1 ? 's' : ''} · ${n(list.reduce((a, p) => a + p.pcs, 0))} pcs</small></h2>
      <div class="jobs">${list.map(p => {
        const [c, l] = PO_STATUS[p.status] || ['wait', p.status];
        const row = `<button class="job" data-go="#po-${esc(p.id)}"><span class="t">${esc(p.locations.join(' + '))} · ${esc(p.format)}</span>
          <span class="chip ${c}">${l}${p.poNo ? ' ' + esc(p.poNo) : ''}</span><span class="m">${n(p.lines)} lines · ${n(p.pcs)} pcs${p.editedBy ? ' · edited by ' + esc(p.editedBy) : ''}</span></button>`;
        return isPO && p.status === 'Draft'
          ? `<div class="pick"><input type="checkbox" data-club="${esc(p.id)}" data-key="${esc(p.brand + '|' + p.format)}" aria-label="Club ${esc(p.locations.join(' + '))} ${esc(p.format)}">${row}</div>`
          : row;
      }).join('')}</div>`;
  }).join('') || '<div class="empty">No purchase orders right now.</div>';

  if (refresh && document.activeElement && document.activeElement.closest && document.activeElement.closest('#view')) return;
  if (view(`<h2 style="margin-top:4px">Morning reports <small>${esc(d.day.split('-').reverse().join('-'))}</small></h2>
    <div class="ups">${ups}</div>${runLine}
    <h2>Stock transfers</h2><div class="jobs">${trs}</div>
    <h2>Purchase orders</h2>${isPO && d.pos.some(p => p.status === 'Draft') ? '<p class="sub">Tick drafts of the same brand and size to club them into one PO.</p>' : ''}${pos}
    <div class="bar" id="clubbar" hidden><div class="in"><span class="grow" id="clubmsg"></span>
      <button class="btn ghost sm" id="clubclear">Clear</button><button class="btn sm" id="club">Club into one PO</button></div></div>`, refresh) === false) return;

  $('view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => location.hash = b.dataset.go);
  $('view').querySelectorAll('input[type=file][data-loc]').forEach(inp => inp.onchange = () => uploadStock(inp));
  if ($('run')) $('run').onclick = e => busy(e.target, 'Making jobs…', makeJobs).catch(fail);

  const boxes = [...$('view').querySelectorAll('[data-club]')];
  const sync = () => {
    const on = boxes.filter(b => b.checked);
    const key = on.length ? on[0].dataset.key : '';
    boxes.forEach(b => { b.disabled = !!key && b.dataset.key !== key; });
    $('clubbar').hidden = !on.length;
    $('clubmsg').textContent = on.length < 2 ? 'Tick one more draft to club' : on.length + ' drafts → one PO';
    $('club').disabled = on.length < 2;
  };
  boxes.forEach(b => b.onchange = sync);
  if ($('clubclear')) $('clubclear').onclick = () => { boxes.forEach(b => b.checked = false); sync(); };
  if ($('club')) $('club').onclick = e => busy(e.target, 'Clubbing…', async () => {
    const r = await api('clubPo', { staff: me(), ids: boxes.filter(b => b.checked).map(b => b.dataset.club) });
    toast('Clubbed into one PO'); location.hash = '#po-' + r.po.id;
  }).catch(fail);

  every(() => { if (!document.hidden && !document.querySelector('#view input:checked') && (location.hash || '#home') === '#home') home(true).catch(() => {}); });
}

async function makeJobs() {
  const r = await api('run', { staff: me() });
  toast(`${r.transfers} transfer job${r.transfers === 1 ? '' : 's'} and ${r.drafts} PO draft${r.drafts === 1 ? '' : 's'} made`);
  await home();
}

// ---------------------------------------------------------------------------
// Morning upload: read the Gofrugal Current Stock report here, send only the needed columns
// ---------------------------------------------------------------------------

const normH = s => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
function readStockReport(rows) {
  const hi = rows.findIndex(r => r.some(c => normH(c) === 'ITEMNAME'));
  if (hi < 0) throw new Error('This is not the Current Stock report: no "Item Name" column.');
  const h = rows[hi].map(normH);
  const col = (...names) => { for (const x of names) { const i = h.indexOf(x); if (i >= 0) return i; } return -1; };
  const c = { item: col('ITEMNAME'), brand: col('BRAND'), model: col('MODELNO', 'MODEL'), pattern: col('PATTERN'), fabric: col('FABRIC'),
              colour: col('COLOUR', 'COLOR'), size: col('SIZE'), qty: col('CURRENTSTOCK', 'STOCK', 'QTY') };
  ['brand', 'model', 'colour', 'size', 'qty'].forEach(k => { if (c[k] < 0) throw new Error('The report has no ' + k.toUpperCase() + ' column.'); });
  const out = []; let total = null;
  rows.forEach((r, i) => {
    if (i === hi) return;
    const item = String(r[c.item] == null ? '' : r[c.item]).trim();
    const isTotal = /total/i.test(item) || (!item && r.some(x => /total/i.test(String(x))));
    if (isTotal) { const v = Number(r[c.qty]); if (!isNaN(v) && String(r[c.qty]).trim() !== '') total = v; return; }
    if (i < hi || !item) return;
    const g = k => c[k] < 0 ? '' : String(r[c[k]] == null ? '' : r[c[k]]).trim();
    out.push([item, g('brand'), g('model'), g('pattern'), g('fabric'), g('colour'), g('size'), Number(r[c.qty]) || 0]);
  });
  if (!out.length) throw new Error('The report has no stock lines.');
  return { rows: out, total };
}

async function sheetRows(file) {
  if (!window.XLSX) throw new Error('The Excel reader did not load. Check the internet and reload the page.');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }) }));
}

async function uploadStock(inp) {
  const file = inp.files[0]; if (!file) return;
  const loc = inp.dataset.loc, lbl = inp.parentElement;
  lbl.classList.add('ghost'); lbl.firstChild.textContent = 'Uploading…';
  try {
    const sheets = await sheetRows(file);
    const rep = readStockReport(sheets[0].rows);
    const r = await api('uploadStock', { staff: me(), location: loc, file: file.name, rows: rep.rows, reportTotal: rep.total });
    toast(`${loc}: ${n(r.lines)} lines, ${n(r.pcs)} pcs uploaded`);
    if (r.status.every(s => s.done)) {
      const h = await api('home');
      if (!h.ranToday) { await makeJobs(); return; }
    }
    await home();
  } catch (e) { fail(e); await home().catch(() => {}); }
}

// ---------------------------------------------------------------------------
// Stock transfer job
// ---------------------------------------------------------------------------

function linesTable(items, locs, opts) {
  opts = opts || {};
  let last = '';
  const rows = items.map((l, i) => {
    const grp = l.i + ' · ' + l.m;
    const head = grp !== last ? `<tr class="grp"><td colspan="${3 + locs.length + (locs.length > 1 ? 1 : 0) + (opts.edit ? 1 : 0)}">${esc(grp)}</td></tr>` : '';
    last = grp;
    const cells = locs.map(loc => {
      const v = typeof l.q === 'object' ? (l.q[loc] || 0) : l.q;
      return opts.edit ? `<td class="n"><input class="q" type="number" inputmode="numeric" min="0" step="1" value="${v || ''}" data-i="${i}" data-loc="${esc(loc)}" aria-label="${esc(l.m + ' ' + l.c + ' ' + l.s + ' ' + loc)}"></td>`
                       : `<td class="n">${v || ''}</td>`;
    }).join('');
    const tot = locs.length > 1 ? `<td class="n tot" data-tot="${i}">${sum(l.q)}</td>` : '';
    return `${head}<tr data-row="${i}" class="${l.added ? 'added' : ''}" data-s="${esc((l.m + ' ' + l.c + ' ' + l.s + ' ' + l.i).toUpperCase())}">
      <td>${esc(l.c)}</td><td>${esc(l.s)}</td><td>${/^N\/?A$/i.test(l.p || '') ? '' : esc(l.p || '')}</td>${cells}${tot}${opts.edit ? `<td><button class="x" data-del="${i}">Remove</button></td>` : ''}</tr>`;
  }).join('');
  return `<div class="tbl-wrap"><table class="lines"><thead><tr><th>Colour</th><th>Size</th><th>Pattern</th>${locs.map(l => `<th class="n">${esc(opts.qtyLabel || l)}</th>`).join('')}${locs.length > 1 ? '<th class="n">Total</th>' : ''}${opts.edit ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function searchBox(id) {
  return `<input type="search" id="${id}" placeholder="Find a model, colour or size" aria-label="Find a line">`;
}
function wireSearch(id) {
  const box = $(id); if (!box) return;
  box.oninput = () => {
    const q = box.value.trim().toUpperCase();
    $('view').querySelectorAll('tr[data-s]').forEach(tr => tr.hidden = q && tr.dataset.s.indexOf(q) < 0);
    $('view').querySelectorAll('tr.grp').forEach(tr => tr.hidden = !!q);
  };
}

async function transferView(id) {
  setHead('Stock transfer', '#home');
  const { job } = await api('transfer', { id });
  const mine = job.takenBy === me();
  const isT = can('Transfer');
  let act = '';
  if (job.status === 'Open' && isT) act = `<button class="btn wide" id="take">I'll do this transfer</button>`;
  else if (job.status === 'Taken' && mine) act = `<form class="stack panel" id="done"><b>After you make the transfer in Gofrugal</b>
      <label>Gofrugal transfer number<input name="no" required autocomplete="off"></label>
      <label>Pieces sent<input name="pcs" type="number" inputmode="numeric" min="0" step="1" required value="${job.pcs}"></label>
      <button class="btn">Mark transfer done</button></form>`;
  else if (job.status === 'Taken') act = `<div class="note">${esc(job.takenBy)} is doing this transfer.</div>`;
  else if (job.status === 'Done') act = `<div class="good">Done by ${esc(job.doneBy)} · ${esc(job.doneAt)} · Gofrugal No. ${esc(job.transferNo)} · ${n(job.piecesSent)} pcs sent</div>`;
  else if (!isT) act = `<p class="sub">Abdul, Vimala or Pavithra take transfer jobs.</p>`;
  view(`<h2 style="margin-top:4px">${esc(job.from)} → ${esc(job.to)} <small>${esc(job.id)}</small></h2>
    <div class="facts"><span><b>${n(job.lines)}</b> lines</span><span><b>${n(job.pcs)}</b> pcs to send</span><span>Made ${esc(job.createdAt)}</span></div>
    ${job.notes ? `<div class="note">${esc(job.notes)}</div>` : ''}${act}
    <div class="tools">${searchBox('find')}</div>${linesTable(job.items, [job.to], { qtyLabel: 'Send' })}`);
  wireSearch('find');
  if ($('take')) $('take').onclick = e => busy(e.target, 'Taking…', async () => { await api('takeTransfer', { id, staff: me() }); toast('The job is yours'); await transferView(id); }).catch(fail);
  if ($('done')) $('done').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    busy(f.querySelector('button'), 'Saving…', async () => {
      await api('doneTransfer', { id, staff: me(), transferNo: f.no.value, pieces: Number(f.pcs.value) });
      toast('Transfer done'); location.hash = '#home';
    }).catch(fail);
  };
}

// ---------------------------------------------------------------------------
// Purchase order: edit, send to Shibi & Devi, finalise and export
// ---------------------------------------------------------------------------

let PO = null, dirty = false;
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

async function poView(id) {
  setHead('Purchase order', '#home');
  const { po } = await api('po', { id });
  PO = po; dirty = false;
  renderPo();
}

function renderPo() {
  const po = PO;
  const editable = can('PO') && /Draft|Sent/.test(po.status);
  const [c, l] = PO_STATUS[po.status] || ['wait', po.status];
  const pcs = po.items.reduce((a, x) => a + sum(x.q), 0);
  let act = '';
  if (!can('PO')) act = '<p class="sub">Uma and Pavithra prepare purchase orders.</p>';
  else if (po.status === 'Draft') act = `<button class="btn magenta" id="send">Send to Shibi & Devi</button>`;
  else if (po.status === 'Sent') act = `<span class="grow">Sent by ${esc(po.sentBy)} · ${esc(po.sentAt)}. After their call, make any changes, then finalise.</span><button class="btn" id="fin">Finalise & export PDF</button>`;
  else if (po.status === 'Open') act = `<span class="grow">PO ${esc(po.poNo)} finalised by ${esc(po.finalisedBy)}</span><button class="btn" id="pdf">Download PDF</button>`;
  view(`<h2 style="margin-top:4px">${esc(po.brand)} <span class="chip ${c}">${l}${po.poNo ? ' ' + esc(po.poNo) : ''}</span></h2>
    <div class="facts"><span><b>${esc(po.locations.join(' + '))}</b></span><span>Size format <b>${esc(po.format)}</b></span>
      <span><b id="lc">${n(po.items.length)}</b> lines</span><span><b id="pc">${n(pcs)}</b> pcs</span><span>${esc(po.id)}</span></div>
    ${po.notes ? `<div class="note">${esc(po.notes)}</div>` : ''}
    <div class="tools">${searchBox('find')}${editable ? '<button class="btn ghost sm" id="addbtn">Add a line</button>' : ''}${editable && po.status === 'Draft' ? '<button class="btn ghost sm" id="cancel">Cancel PO</button>' : ''}</div>
    <form class="add" id="addform" hidden>
      <label>Item<select name="i">${[...new Set(po.items.map(x => x.i).concat(INIT.poItems))].map(x => `<option>${esc(x)}</option>`).join('')}</select></label>
      <label>Model No<input name="m" required list="models" autocomplete="off"></label>
      <label>Colour<input name="c" required list="colours" autocomplete="off"></label>
      <label>Size<input name="s" required autocomplete="off"></label>
      ${po.locations.map(loc => `<label>${esc(loc)}<input name="q_${esc(loc)}" type="number" min="0" step="1" inputmode="numeric"></label>`).join('')}
      <button class="btn sm">Add</button>
      <datalist id="models">${[...new Set(po.items.map(x => x.m))].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <datalist id="colours">${[...new Set(po.items.map(x => x.c))].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    </form>
    ${linesTable(po.items, po.locations, { edit: editable })}
    <div class="bar"><div class="in">${editable ? '<button class="btn ghost" id="save" hidden>Save changes</button>' : ''}${act}</div></div>`);
  wireSearch('find');
  const mark = () => {
    dirty = true; if ($('save')) $('save').hidden = false;
    $('lc').textContent = n(PO.items.filter(x => !x.gone).length);
    $('pc').textContent = n(PO.items.filter(x => !x.gone).reduce((a, x) => a + sum(x.q), 0));
  };
  $('view').querySelectorAll('input.q').forEach(inp => inp.oninput = () => {
    const it = PO.items[inp.dataset.i];
    it.q[inp.dataset.loc] = Math.max(0, Math.round(Number(inp.value) || 0));
    inp.classList.add('ch');
    const t = $('view').querySelector(`[data-tot="${inp.dataset.i}"]`); if (t) t.textContent = sum(it.q);
    mark();
  });
  $('view').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const it = PO.items[b.dataset.del]; it.gone = !it.gone;
    b.closest('tr').classList.toggle('gone', it.gone); b.textContent = it.gone ? 'Undo' : 'Remove';
    mark();
  });
  if ($('addbtn')) $('addbtn').onclick = () => { $('addform').hidden = !$('addform').hidden; if (!$('addform').hidden) $('addform').m.focus(); };
  if ($('addform')) $('addform').onsubmit = e => {
    e.preventDefault();
    const f = e.target, q = {};
    po.locations.forEach(loc => { const v = Math.round(Number(f['q_' + loc].value) || 0); if (v > 0) q[loc] = v; });
    if (!sum(q)) return toast('Type a quantity for at least one location.', true);
    PO.items.push({ i: f.i.value, b: po.brand, m: f.m.value.trim().toUpperCase(), c: f.c.value.trim().toUpperCase(), s: f.s.value.trim().toUpperCase(), p: '', f: '', q, added: true });
    dirty = true; renderPo(); $('save').hidden = false; toast('Line added. Save changes to keep it.');
  };
  if ($('save')) $('save').onclick = e => busy(e.target, 'Saving…', savePo).catch(fail);
  if ($('send')) $('send').onclick = e => busy(e.target, 'Sending…', async () => {
    if (dirty) await savePo();
    const r = await api('sendPo', { id: PO.id, staff: me() }); PO = r.po; dirty = false; renderPo(); toast('Sent to Shibi & Devi');
  }).catch(fail);
  if ($('fin')) $('fin').onclick = e => {
    if (!confirm('Finalise this PO? It gets its PO number and cannot be changed after this.')) return;
    busy(e.target, 'Finalising…', async () => {
      if (dirty) await savePo();
      const r = await api('finalisePo', { id: PO.id, staff: me() }); PO = r.po; dirty = false;
      await downloadPdf(); renderPo(); toast('PO ' + PO.poNo + ' finalised');
    }).catch(fail);
  };
  if ($('pdf')) $('pdf').onclick = e => busy(e.target, 'Preparing PDF…', downloadPdf).catch(fail);
  if ($('cancel')) $('cancel').onclick = e => {
    const why = prompt('Why is this PO cancelled?'); if (!why) return;
    busy(e.target, 'Cancelling…', async () => { await api('cancelPo', { id: PO.id, staff: me(), reason: why }); dirty = false; toast('PO cancelled'); location.hash = '#home'; }).catch(fail);
  };
}

async function savePo() {
  const lines = PO.items.filter(x => !x.gone);
  const r = await api('savePo', { id: PO.id, staff: me(), lines });
  PO = r.po; dirty = false; renderPo(); toast('Changes saved');
}

async function downloadPdf() {
  const r = await api('pdfPo', { id: PO.id });
  const bytes = Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------------------------------------------------------------------------
// Review (Shibi, Devi): every PO with its location split
// ---------------------------------------------------------------------------

function adminLogin(after, title) {
  setHead(title || 'PO review');
  view(`<form class="stack panel" id="login"><p class="sub">Shibi and Devi sign in with their PIN.</p>
    <label>Name<select name="who">${INIT.approvers.map(a => `<option>${esc(a)}</option>`).join('')}</select></label>
    <label>PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
    <button class="btn">Sign in</button></form>`);
  $('login').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    busy(f.querySelector('button'), 'Checking…', async () => {
      await api('login', { approver: f.who.value, pin: f.pin.value });
      tab.set('hubAdmin', f.who.value); tab.set('hubPin', f.pin.value); await after();
    }).catch(fail);
  };
}
const admin = () => ({ approver: tab.get('hubAdmin'), pin: tab.get('hubPin') });

async function reviewRoute(rest) {
  if (!tab.get('hubAdmin')) return adminLogin(() => reviewRoute(rest));
  const id = rest.replace(/^-/, '');
  return id ? reviewPo(id) : reviewList();
}

async function reviewList(refresh) {
  if (!refresh) setHead('PO review');
  const d = await api('review', admin());
  const sent = d.pos.filter(p => p.status === 'Sent'), drafts = d.pos.filter(p => p.status === 'Draft'), done = d.pos.filter(p => p.status === 'Open');
  const rows = list => list.length ? `<div class="jobs">${list.map(p => {
    const [c, l] = PO_STATUS[p.status] || ['wait', p.status];
    return `<button class="job" data-go="#review-${esc(p.id)}"><span class="t">${esc(p.brand)} · ${esc(p.locations.join(' + '))}</span>
      <span class="chip ${c}">${l}${p.poNo ? ' ' + esc(p.poNo) : ''}</span><span class="m">${esc(p.format)} · ${n(p.lines)} lines · ${n(p.pcs)} pcs${p.sentBy ? ' · sent by ' + esc(p.sentBy) + ', ' + esc(p.sentAt) : ''}</span></button>`;
  }).join('')}</div>` : '<div class="empty">None.</div>';
  if (view(`<h2 style="margin-top:4px">To check <small>${sent.length}</small></h2>${rows(sent)}
    <h2>Finalised today <small>${done.length}</small></h2>${rows(done)}
    <h2>Drafts being prepared <small>${drafts.length}</small></h2>${rows(drafts)}
    <p class="sub" style="margin-top:24px"><a href="#smu">Load an SMU workbook</a></p>`, refresh) === false) return;
  $('view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => location.hash = b.dataset.go);
  every(() => { if (!document.hidden && location.hash === '#review') reviewList(true).catch(() => {}); });
}

async function reviewPo(id) {
  setHead('PO review', '#review');
  const { po } = await api('po', { id });
  const [c, l] = PO_STATUS[po.status] || ['wait', po.status];
  const byLoc = po.locations.map(loc => `<span>${esc(loc)} <b>${n(po.items.reduce((a, x) => a + (x.q[loc] || 0), 0))}</b></span>`).join('');
  view(`<h2 style="margin-top:4px">${esc(po.brand)} <span class="chip ${c}">${l}${po.poNo ? ' ' + esc(po.poNo) : ''}</span></h2>
    <div class="facts"><span>Size format <b>${esc(po.format)}</b></span><span><b>${n(po.lines)}</b> lines</span><span><b>${n(po.pcs)}</b> pcs</span>${po.locations.length > 1 ? byLoc : `<span><b>${esc(po.locations[0])}</b></span>`}</div>
    <div class="facts">${po.sentBy ? `<span>Sent by <b>${esc(po.sentBy)}</b> · ${esc(po.sentAt)}</span>` : ''}${po.editedBy ? `<span>Last edited by ${esc(po.editedBy)} · ${esc(po.editedAt)}</span>` : ''}</div>
    ${po.notes ? `<div class="note">${esc(po.notes)}</div>` : ''}
    ${po.status === 'Sent' ? `<p class="sub">Call ${esc(po.sentBy)} if anything needs changing. ${esc(po.sentBy)} finalises it after your call.</p>` : ''}
    <div class="tools">${searchBox('find')}</div>${linesTable(po.items, po.locations)}`);
  wireSearch('find');
}

// ---------------------------------------------------------------------------
// SMU workbook (admin): one workbook per location, brand tabs; frozen for 6 months
// ---------------------------------------------------------------------------

async function smuView() {
  if (!tab.get('hubAdmin')) return adminLogin(smuView, 'Load SMU');
  setHead('Load SMU', '#review');
  view(`<form class="stack panel" id="smu">
    <p class="sub">Upload a location's SMU workbook (the "… SMU (Gofrugal names)" file). It replaces that location's SMU in the hub.</p>
    <label>Location<select name="loc">${INIT.locations.filter(l => l.refill).map(l => `<option>${esc(l.name)}</option>`).join('')}</select></label>
    <label>Workbook<input name="file" type="file" accept=".xlsx,.xls" required></label>
    <button class="btn">Load SMU</button></form><div id="smuout"></div>`);
  $('smu').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    busy(f.querySelector('button'), 'Loading…', async () => {
      const sheets = await sheetRows(f.file.files[0]);
      const rows = [];
      sheets.filter(s => !/^(read ?me|dropped)$/i.test(s.name.trim())).forEach(s => {
        const h = (s.rows[0] || []).map(normH);
        const c = k => h.indexOf(k);
        const ix = ['ITEMNAME', 'BRAND', 'MODELNO', 'PATTERN', 'FABRIC', 'COLOUR', 'SIZE', 'SMUQTY'].map(c);
        if (ix[0] < 0 || ix[7] < 0) return;
        s.rows.slice(1).forEach(r => {
          const q = Number(r[ix[7]]);
          if (q > 0) rows.push(ix.slice(0, 7).map(i => i < 0 ? '' : String(r[i] == null ? '' : r[i]).trim()).concat([q]));
        });
      });
      if (!rows.length) throw new Error('No lines with an SMU Qty were found in this workbook.');
      const r = await api('loadSmu', Object.assign(admin(), { location: f.loc.value, rows }));
      $('smuout').innerHTML = `<div class="good">${esc(r.location)}: ${n(r.lines)} SMU lines, ${n(r.pcs)} pcs loaded.</div>`;
    }).catch(fail);
  };
}
