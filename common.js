// Shared by the three task screens: Task creation, Admins' deck, Task board.
// The pages only talk to the Store Dashboard Apps Script app; the Gemini key and PINs stay there.
const API_URL = 'https://script.google.com/macros/s/AKfycbw-dmX6_CdA0Bp_7OzB5ZzE6_ZgH6HTCddw8zdmoxWt_-fnB5ODK6t2oxhm19mJWB82Lw/exec';

/** One request to the Store Dashboard. Sent as text/plain so the browser needs no extra permission check. */
async function api(action, data) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action }, data || {}))
    });
  } catch (e) {
    throw new Error('No internet connection, or the server could not be reached. Try again.');
  }
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('The server sent an unexpected answer. Try again.'); }
  if (!j.ok) throw new Error(j.error || 'Something went wrong.');
  return j.data;
}

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};
const session = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
};
const newToken = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const reducedMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

function ago(hours) {
  if (hours == null) return '';
  if (hours < 1) return Math.max(1, Math.round(hours * 60)) + ' min ago';
  if (hours < 48) return Math.round(hours) + ' h ago';
  return Math.round(hours / 24) + ' days ago';
}

/** "16 Dec 2026, 11:20 AM" → "16 Dec, 11:20 AM" */
const shortWhen = s => String(s || '').replace(/ \d{4},/, ',');

/** Recorded / Approved / Completed times for one task, shown on every task card. */
function timeline(t) {
  const step = (cls, label, when, extra) => `<li class="${cls}${when ? ' on' : ''}"><span class="lbl">${label}</span>` +
    (when ? `<span class="val">${esc(shortWhen(when))}${extra ? ' · ' + esc(extra) : ''}</span>` : '<span class="val no">not yet</span>') + '</li>';
  if (t.assignedBy) return '<ol class="tl">' +
    step('rec', 'Given', t.createdAt, 'by ' + t.assignedBy) +
    step('fin', 'Completed', t.completedAt) + '</ol>';
  return '<ol class="tl">' +
    step('rec', 'Recorded', t.createdAt) +
    step('ok', 'Approved', t.proceedAt, t.proceedBy ? 'by ' + t.proceedBy : '') +
    step('fin', 'Completed', t.completedAt) + '</ol>';
}

/** "From Shibi" pill for a task an admin gave to one staff member. */
const fromTag = t => t.assignedBy ? `<span class="from">From ${esc(t.assignedBy)}</span>` : '';

/** A coloured circle with the person's first letter; the colour is fixed per name. */
const AVATAR_COLOURS = ['#B5136B', '#0E8C86', '#C46A00', '#3B2A85', '#7B2D8E', '#D1452F', '#1F7A3A', '#9C1F4E'];
function avatar(name, cls) {
  const n = String(name || '?');
  let h = 0; for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return `<span class="av ${cls || ''}" style="--av:${AVATAR_COLOURS[h % AVATAR_COLOURS.length]}" aria-hidden="true">${esc(n.charAt(0).toUpperCase())}</span>`;
}

/** Plays a task's voice note (fetched only when Listen is pressed). A second tap stops it. */
const voiceCache = {};
let playing = null, playingBtn = null;
function resetPlay_() {
  if (playingBtn) { playingBtn.classList.remove('on'); playingBtn.querySelector('span').textContent = 'Listen'; playingBtn.disabled = false; }
  playing = null; playingBtn = null;
}
async function playVoice(id, btn, onError) {
  if (playing) {
    const same = playingBtn === btn;
    const a = playing; resetPlay_(); a.pause();
    if (same) return;
  }
  const label = btn.querySelector('span');
  try {
    btn.disabled = true; label.textContent = 'Loading';
    if (!voiceCache[id]) {
      const v = await api('audio', { id });
      voiceCache[id] = 'data:' + v.mime + ';base64,' + v.audio;
    }
    const a = new Audio(voiceCache[id]);
    playing = a; playingBtn = btn;
    btn.classList.add('on'); label.textContent = 'Stop'; btn.disabled = false;
    a.onended = () => { if (playing === a) resetPlay_(); };
    await a.play();
  } catch (e) {
    btn.disabled = false; label.textContent = 'Listen';
    if (playingBtn === btn) { playing = null; playingBtn = null; }
    if (onError) onError(e.message);
  }
}

/** A short burst of coloured paper from a point on screen (skipped when motion is reduced). */
function confetti(x, y) {
  if (reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  const dpr = window.devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  document.body.appendChild(c);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const cols = ['#B5136B', '#F6A21E', '#0E8C86', '#3B2A85', '#FF6FA8'];
  const bits = Array.from({ length: 90 }, () => ({
    x, y, vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 11 - 4,
    w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
    c: cols[Math.floor(Math.random() * cols.length)]
  }));
  const t0 = performance.now();
  (function frame(t) {
    const k = (t - t0) / 1000;
    g.clearRect(0, 0, innerWidth, innerHeight);
    bits.forEach(b => {
      b.vy += 0.38; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.globalAlpha = Math.max(0, 1 - k / 1.6);
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
    });
    if (k < 1.6) requestAnimationFrame(frame); else c.remove();
  })(t0);
}

// ---------------------------------------------------------------------------
// Voice recording → 16 kHz mono WAV (a format Gemini always accepts)
// ---------------------------------------------------------------------------

async function blobToWav(blob) {
  const buf = await blob.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const audio = await new Promise((ok, bad) => ctx.decodeAudioData(buf, ok, bad));
  ctx.close && ctx.close();
  const rate = 16000;
  const len = Math.max(1, Math.round(audio.duration * rate));
  const mono = new Float32Array(len);
  const ratio = audio.sampleRate / rate;
  for (let ch = 0; ch < audio.numberOfChannels; ch++) {
    const d = audio.getChannelData(ch);
    for (let i = 0; i < len; i++) mono[i] += (d[Math.min(d.length - 1, Math.floor(i * ratio))] || 0) / audio.numberOfChannels;
  }
  const out = new DataView(new ArrayBuffer(44 + len * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) {
    const v = Math.max(-1, Math.min(1, mono[i]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return { blob: new Blob([out], { type: 'audio/wav' }), seconds: audio.duration };
}

function blobToBase64(blob) {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => bad(new Error('Could not read the recording.'));
    r.readAsDataURL(blob);
  });
}
