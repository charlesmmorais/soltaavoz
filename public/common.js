// Utilitários compartilhados entre TV e celular.
/* global io */
export const $ = (s, root = document) => root.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const normalize = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const initialOf = s => (normalize(s).toUpperCase().match(/[A-Z]/) || [''])[0];

export function connect() {
  return io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 3000 });
}
export function call(socket, event, data = {}) {
  return new Promise(resolve => socket.timeout(8000).emit(event, data, (err, res) => resolve(err ? { error: 'Sem resposta do servidor. Verifique a conexão.' } : res)));
}

export const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { sessionStorage.setItem(k, JSON.stringify(v)); },
  del(k) { sessionStorage.removeItem(k); },
};

// Relógio sincronizado com o servidor.
export const clock = {
  offset: 0,
  sync(serverNow) { const o = serverNow - Date.now(); this.offset = Math.abs(o - this.offset) > 250 ? o : this.offset * 0.7 + o * 0.3; },
  now() { return Date.now() + this.offset; },
};

// Efeitos sonoros sintetizados (sem arquivos de áudio).
export const sound = (() => {
  let ctx = null, muted = localStorage.getItem('soltaavoz:mute') === '1';
  function unlock() {
    try { ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch { /* sem áudio */ }
    return ctx && ctx.state === 'running';
  }
  function tone(freq, dur = 0.12, { type = 'sine', vol = 0.12, at = 0, slide } = {}) {
    if (muted || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  return {
    unlock,
    get ready() { return Boolean(ctx && ctx.state === 'running'); },
    get muted() { return muted; },
    toggle() { muted = !muted; localStorage.setItem('soltaavoz:mute', muted ? '1' : '0'); return muted; },
    tap() { tone(660, 0.05, { type: 'triangle', vol: 0.08 }); },
    tick(urgent) { tone(urgent ? 1046 : 880, 0.05, { type: 'square', vol: 0.04 }); },
    lock() { tone(392, 0.07, { type: 'triangle', vol: 0.16 }); tone(784, 0.12, { type: 'triangle', vol: 0.1, at: 0.05 }); },
    turn() { [523, 659, 784].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.1, at: i * 0.07 })); },
    out() { tone(330, 0.45, { type: 'sawtooth', vol: 0.06, slide: 90 }); },
    veto() { tone(180, 0.18, { type: 'square', vol: 0.07 }); tone(140, 0.3, { type: 'square', vol: 0.07, at: 0.18 }); },
    pop() { tone(500, 0.08, { vol: 0.1, slide: 900 }); },
    card() { [392, 523, 659, 1046].forEach((f, i) => tone(f, 0.16, { type: 'sine', vol: 0.09, at: i * 0.06 })); },
    win() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, i > 4 ? 0.4 : 0.14, { type: 'triangle', vol: 0.12, at: i * 0.11 })); },
  };
})();

// Narração pela síntese de voz do navegador.
export const narrator = {
  on: localStorage.getItem('soltaavoz:narrator') !== '0',
  toggle() { this.on = !this.on; localStorage.setItem('soltaavoz:narrator', this.on ? '1' : '0'); if (!this.on) speechSynthesis?.cancel(); return this.on; },
  say(text, { interrupt = false } = {}) {
    if (!this.on || sound.muted || !('speechSynthesis' in window)) return;
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR';
    u.rate = 1.1;
    const voice = speechSynthesis.getVoices().find(v => /pt[-_]BR/i.test(v.lang));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  },
};

// Mantém foco, texto e cursor dos campos durante uma re-renderização.
export function preserveInputs(root, render) {
  const active = document.activeElement;
  const focusId = active && root.contains(active) ? active.id : null;
  const values = [...root.querySelectorAll('input[id]')].map(el => [el.id, el.value]);
  const sel = focusId && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  render();
  for (const [id, v] of values) { const el = document.getElementById(id); if (el) el.value = v; }
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(...sel); } catch { /* ok */ } }
  }
}

// Confete em canvas.
export function confetti(duration = 3500) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.append(c);
  const ctx = c.getContext('2d');
  const resize = () => { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; };
  resize();
  const colors = ['#ffd166', '#7c5cff', '#2de2c4', '#ff6b8b', '#5ad1ff', '#ffffff'];
  const parts = Array.from({ length: 220 }, () => ({
    x: Math.random() * c.width, y: -Math.random() * c.height * 0.6, vx: (Math.random() - 0.5) * 6, vy: 3 + Math.random() * 6,
    r: (4 + Math.random() * 7) * devicePixelRatio, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const end = performance.now() + duration;
  (function frame(t) {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy * devicePixelRatio; p.vy += 0.05; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, (end - t) / 800));
      ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore();
    }
    if (t < end) requestAnimationFrame(frame); else c.remove();
  })(performance.now());
}

// Reação flutuante (emoji subindo pela tela).
export function floatReaction(emoji, label = '', color = '#fff') {
  const el = document.createElement('div');
  el.className = 'float-reaction';
  el.style.left = 8 + Math.random() * 80 + '%';
  el.innerHTML = `<span>${esc(emoji)}</span>${label ? `<small style="--c:${esc(color)}">${esc(label)}</small>` : ''}`;
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}

export function toast(text, kind = '') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box); }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  box.append(el);
  setTimeout(() => el.classList.add('leaving'), 2600);
  setTimeout(() => el.remove(), 3100);
}

export const pips = (score, target) => Array.from({ length: Math.max(target, score) }, (_, i) => `<i class="${i < score ? 'on' : ''}"></i>`).join('');
