// Shared by the task page and the dashboard.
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

function ago(hours) {
  if (hours == null) return '';
  if (hours < 1) return Math.max(1, Math.round(hours * 60)) + ' min ago';
  if (hours < 48) return Math.round(hours) + ' h ago';
  return Math.round(hours / 24) + ' days ago';
}

/** Plays a task's voice note (fetched only when ▶ is pressed). */
const voiceCache = {};
let playing = null, playingBtn = null;
function resetPlay_() {
  if (playingBtn) { playingBtn.textContent = '▶ Listen'; playingBtn.disabled = false; }
  playing = null; playingBtn = null;
}
async function playVoice(id, btn) {
  if (playing) {                                   // a second tap stops it
    const same = playingBtn === btn;
    const a = playing; resetPlay_(); a.pause();
    if (same) return;
  }
  try {
    btn.disabled = true; btn.textContent = '…';
    if (!voiceCache[id]) {
      const v = await api('audio', { id });
      voiceCache[id] = 'data:' + v.mime + ';base64,' + v.audio;
    }
    const a = new Audio(voiceCache[id]);
    playing = a; playingBtn = btn;
    btn.textContent = '■ Stop'; btn.disabled = false;
    a.onended = () => { if (playing === a) resetPlay_(); };
    await a.play();
  } catch (e) {
    btn.textContent = '▶ Listen'; btn.disabled = false;
    if (playingBtn === btn) { playing = null; playingBtn = null; }
    alertBox(e.message);
  }
}

function alertBox(text, kind) {
  const box = $('msg');
  if (!box) return;
  box.className = 'msg ' + (kind || 'err');
  box.textContent = text;
  box.hidden = !text;
  if (text) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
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
