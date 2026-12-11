// Banda virtual do Solta a Voz: arranjos por estilo tocados com instrumentos modelados em Web Audio
// (piano, piano elétrico, violão e baixo de corda pinçada, harpa, banjo, cordas, caixinha de música,
// sinos e bateria), com mixagem, compressor e reverberação de sala.
//
// arrange(song) é puro (roda no Node e é testado); playSong() toca os eventos no navegador.
import { midiToHz, NOTE_NAMES } from './music.mjs';

// ---------- arranjo ----------
const third = ch => (ch.root + (ch.quality === 'maj' ? 4 : 3)) % 12;
const triad = ch => [ch.root, third(ch), (ch.root + 7) % 12];
const low = (pc, lo) => lo + ((((pc - lo) % 12) + 12) % 12); // nota da classe pc em [lo, lo+12)
const voicing = (ch, center) => triad(ch).map(pc => low(pc, center - 6)).sort((a, b) => a - b);
const arp = (ch, base) => { const r = low(ch.root, base); return [r, low(third(ch), r), low((ch.root + 7) % 12, r), r + 12]; };
const same = (a, b) => Boolean(a && b && a.root === b.root && a.quality === b.quality);
const fifthNear = r => (r + 7 <= 50 ? r + 7 : r - 5);

function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

const STYLES = {
  // Canção de ninar: piano suave, caixinha de música em arpejo, cordas e chocalho leve.
  ninar: {
    count: 0.25,
    beat(S, k) {
      const { t, beat, ch, pos } = k;
      if (k.change || pos === 0) { S.chord('piano', ch, 62, t, beat * k.run, 0.42, 0.014); S.note('piano', low(ch.root, 36), t, beat * k.run, 0.48); }
      if (k.change) S.chord('strings', ch, 67, t, beat * k.run, 0.45);
      const a = arp(ch, 72), pat = [0, 1, 2, 3, 2, 1, 2, 1];
      for (let e = 0; e < 2; e++) S.note('box', a[pat[(k.b * 2 + e) % 8]], t + (e * beat) / 2, beat, e ? 0.28 : 0.38);
      if (!k.intro) { S.hit('shaker', t, 0.22); S.hit('shaker', t + beat / 2, 0.12); }
    },
    end(S, t, ch, beat) {
      S.chord('piano', ch, 62, t, 3.5, 0.5, 0.04);
      S.note('piano', low(ch.root, 36), t, 3.5, 0.5);
      S.chord('strings', ch, 67, t, 3.5, 0.45);
      arp(ch, 72).forEach((m, j) => S.note('box', m, t + (j * beat) / 2, 1.2, 0.34));
    },
  },
  // Folk: violão em batida, baixo, bumbo e escovinha, pandeirola e sinos no começo dos compassos.
  folk: {
    count: 0.45,
    beat(S, k) {
      const { t, beat, ch, pos } = k;
      S.strum('guitar', ch, t, beat * 0.55, pos % 2 ? 0.5 : 0.72);
      S.strum('guitar', ch, t + beat / 2, beat * 0.45, 0.38, true);
      const r = low(ch.root, 36);
      S.note('bass', pos % 2 === 0 ? r : fifthNear(r), t, beat * 0.95, pos % 2 ? 0.6 : 0.8);
      if (!k.intro) {
        if (pos % 2 === 0) S.hit('kick', t, 0.55); else { S.hit('brush', t, 0.55); S.hit('tamb', t, 0.4); }
        S.hit('tamb', t + beat / 2, 0.16);
      }
      if (pos === 0 && k.bar % 2 === 0) S.note('bell', low(ch.root, 72), t, 2.5, 0.3);
    },
    end(S, t, ch) {
      S.strum('guitar', ch, t, 3, 0.85);
      S.note('bass', low(ch.root, 36), t, 3, 0.85);
      S.note('bell', low(ch.root, 72), t, 4, 0.4);
      S.hit('kick', t, 0.7);
      S.hit('crash', t, 0.5);
    },
  },
  // Country: baixo alternando tônica e quinta, violão no contratempo, banjo em rolo e escovinha.
  country: {
    count: 0.5,
    beat(S, k) {
      const { t, beat, ch, pos } = k;
      const r = low(ch.root, 36);
      if (pos % 2 === 0) S.note('bass', pos === 0 || k.change ? r : fifthNear(r), t, beat * 0.8, 0.8);
      else S.strum('guitar', ch, t, beat * 0.3, 0.62);
      const a = arp(ch, 67), pat = [0, 2, 1, 3, 0, 2, 1, 3];
      for (let e = 0; e < 2; e++) S.note('banjo', a[pat[(k.b * 2 + e) % 8]], t + (e * beat) / 2, beat * 0.6, e ? 0.28 : 0.36);
      if (!k.intro) {
        if (pos % 2 === 0) S.hit('kick', t, 0.55); else S.hit('brush', t, 0.65);
        S.hit('shaker', t, 0.28);
        S.hit('shaker', t + beat / 2, 0.18);
      }
    },
    end(S, t, ch) {
      S.strum('guitar', ch, t, 2.5, 0.85);
      S.note('bass', low(ch.root, 36), t, 2.5, 0.9);
      arp(ch, 67).forEach((m, j) => S.note('banjo', m, t + j * 0.06, 1.5, 0.35));
      S.hit('kick', t, 0.7);
      S.hit('crash', t, 0.45);
    },
  },
  // Valsa: baixo no 1, piano no 2 e 3, harpa em arpejo, cordas e guizos bem baixinhos.
  valsa: {
    count: 0.25,
    beat(S, k) {
      const { t, beat, ch, pos } = k;
      if (pos === 0) S.note('bass', low(ch.root, 36), t, beat * 2.6, 0.62);
      else S.chord('piano', ch, 64, t, beat * 0.7, 0.26, 0.01);
      const a = arp(ch, 55), pat = [0, 1, 2, 3, 2, 1];
      for (let e = 0; e < 2; e++) S.note('harp', a[pat[(pos * 2 + e) % 6]], t + (e * beat) / 2, beat * 1.5, e ? 0.3 : 0.4);
      if (k.change) S.chord('strings', ch, 67, t, beat * k.run, 0.55);
      if (!k.intro) S.hit('sleigh', t, pos === 0 ? 0.2 : 0.1);
    },
    end(S, t, ch) {
      const a = arp(ch, 55);
      [...a, ...a.map(m => m + 12)].forEach((m, j) => S.note('harp', m, t + j * 0.07, 3, 0.4));
      S.chord('strings', ch, 67, t, 4, 0.6);
      S.note('bass', low(ch.root, 36), t, 4, 0.7);
      S.chord('box', ch, 79, t + 0.6, 2, 0.3, 0.09);
    },
  },
  // Pop-rock: bateria completa com viradas, baixo em colcheias, piano elétrico sincopado e cordas.
  pop: {
    count: 0.55,
    beat(S, k) {
      const { t, beat, ch, pos, M } = k;
      const r = low(ch.root, 36);
      if (k.intro && !k.lastIntroBar) { if (pos === 0) S.note('bass', r, t, beat * M * 0.95, 0.6); }
      else { S.note('bass', r, t, beat * 0.45, 0.75); S.note('bass', r, t + beat / 2, beat * 0.4, 0.55); }
      if (pos % 2 === 0) S.chord('epiano', ch, 62, t, beat * 1.4, 0.5, 0.006);
      else S.chord('epiano', ch, 62, t + beat / 2, beat * 0.4, 0.32, 0.004);
      if (k.change) S.chord('strings', ch, 69, t, beat * k.run, 0.38);
      const fill = pos === M - 1 && (k.lastIntroBar || (!k.intro && k.songBar % 4 === 3));
      if (fill) {
        [0.35, 0.45, 0.55, 0.72].forEach((v, j) => S.hit('snare', t + (j * beat) / 4, v));
        S.hit('kick', t, 0.5);
        return;
      }
      if (k.intro) return;
      if (pos === 0 && k.songBar % 8 === 0) S.hit('crash', t, 0.45);
      if (pos === 0) S.hit('kick', t, 0.75);
      if (pos === 2) S.hit('kick', t, 0.62);
      if (pos === 1) S.hit('kick', t + beat / 2, 0.4);
      if (pos % 2 === 1) S.hit('snare', t, 0.68);
      S.hit('hat', t, 0.42);
      S.hit(pos === M - 1 ? 'ohat' : 'hat', t + beat / 2, 0.26);
    },
    end(S, t, ch) {
      S.hit('crash', t, 0.6);
      S.hit('kick', t, 0.8);
      S.chord('epiano', ch, 62, t, 3.5, 0.6, 0.01);
      S.chord('strings', ch, 69, t, 3.5, 0.45);
      S.note('bass', low(ch.root, 36), t, 3, 0.85);
    },
  },
};
export const STYLE_NAMES = Object.keys(STYLES);

// Lista de eventos {t (s), i (instrumento), m (MIDI), d (s), v (0–1)} a partir do início da música.
export function arrange(song, { guide = false } = {}) {
  const ev = [], rand = seeded(song.id || song.title);
  const human = a => (rand() * 2 - 1) * a;
  const style = STYLES[song.style] || STYLES.pop;
  const beat = 60 / song.bpm, M = song.meter;
  const gapB = Math.round(song.gap / 1000 / beat);
  const endB = Math.round(song.chords.at(-1).end / 1000 / beat);
  const tonic = { root: Math.max(0, NOTE_NAMES.indexOf(song.key || 'C')), quality: 'maj' };
  const dom = { root: (tonic.root + 7) % 12, quality: 'maj' };
  const chordAt = b => {
    if (b < gapB) return b < gapB - M ? tonic : dom;
    const ms = b * beat * 1000 + 1;
    return song.chords.find(c => ms >= c.start && ms < c.end) || tonic;
  };
  const S = {
    note(i, m, t, d, v) { ev.push({ t: Math.max(0, t + human(0.006)), i, m, d, v: Math.min(1, v * (1 + human(0.08))) }); },
    hit(i, t, v) { ev.push({ t: Math.max(0, t + (i === 'kick' ? 0 : human(0.004))), i, v: Math.min(1, v * (1 + human(0.1))) }); },
    chord(i, ch, center, t, d, v, roll = 0) { voicing(ch, center).forEach((m, j) => S.note(i, m, t + j * roll, d, v)); },
    strum(i, ch, t, d, v, up = false) {
      const r = low(ch.root, 40), ns = [r, r + 7, r + 12, low(third(ch), r + 12), r + 19];
      (up ? ns.slice(2).reverse() : ns).forEach((m, j) => S.note(i, m, t + j * 0.011, d, v * (up ? 0.75 : 1)));
    },
  };
  for (let b = 0; b < endB; b++) {
    const ch = chordAt(b);
    let run = 1;
    while (b + run < endB && same(chordAt(b + run), ch)) run++;
    const intro = b < gapB, pos = b % M;
    style.beat(S, {
      b, t: b * beat, beat, M, pos, bar: Math.floor(b / M), ch, run, intro,
      change: b === 0 || !same(chordAt(b - 1), ch),
      lastIntroBar: intro && b >= gapB - M,
      songBar: Math.floor((b - gapB) / M),
    });
    // Contagem com baquetas no último compasso antes da letra.
    if (intro && b >= gapB - M) S.hit('sticks', b * beat, style.count * (pos === 0 ? 1.2 : 1));
  }
  style.end(S, endB * beat, tonic, beat);
  if (guide) for (const n of song.notes) ev.push({ t: n.start / 1000, i: 'lead', m: n.p, d: (n.end - n.start) / 1000, v: 0.8 });
  return ev.sort((a, b) => a.t - b.t);
}

// ---------- instrumentos (navegador) ----------
const caches = new WeakMap();
function store(ctx) {
  let c = caches.get(ctx);
  if (c) return c;
  const sr = ctx.sampleRate, noise = ctx.createBuffer(1, sr, sr), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  c = { noise, ks: new Map(), reverb: impulse(ctx) };
  caches.set(ctx, c);
  return c;
}
// Resposta de sala: ruído estéreo com decaimento e brilho caindo com o tempo.
function impulse(ctx, secs = 2.4) {
  const sr = ctx.sampleRate, len = Math.floor(sr * secs), buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, k = Math.min(0.93, 0.35 + t * 0.4);
      lp += (1 - k) * (Math.random() * 2 - 1 - lp);
      d[i] = t < 0.015 ? 0 : lp * Math.exp(-t * 3) * 2.2;
    }
  }
  return buf;
}
const env = (g, at, peak, attack, tau) => {
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.setTargetAtTime(0.0001, at + attack, tau);
};
const release = (g, at, tau) => g.gain.setTargetAtTime(0.0001, at, tau);
function osc(ctx, type, freq, at, stop, out) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(out);
  o.start(at);
  o.stop(stop);
  return o;
}
function noiseHit(ctx, x, out, at, { type = 'bandpass', f = 3000, q = 1, peak, attack = 0.001, tau, len }) {
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = x.c.noise;
  fl.type = type;
  fl.frequency.value = f;
  fl.Q.value = q;
  env(g, at, peak, attack, tau);
  s.connect(fl).connect(g).connect(out);
  s.start(at, Math.random() * 0.5);
  s.stop(at + len);
}

// Corda pinçada (Karplus-Strong), gerada uma vez por nota e guardada.
const KS = {
  guitar: { bright: 0.6, decay: 0.9965, len: 2.4, vol: 0.5 },
  banjo: { bright: 0.97, decay: 0.986, len: 1.0, vol: 0.38 },
  harp: { bright: 0.42, decay: 0.998, len: 3.2, vol: 0.62 },
  bass: { bright: 0.22, decay: 0.9985, len: 2.6, vol: 0.8 },
};
function ks(ctx, x, kind, m) {
  const key = kind + m;
  if (x.c.ks.has(key)) return x.c.ks.get(key);
  const P = KS[kind], sr = ctx.sampleRate, period = sr / midiToHz(m), N = Math.max(2, Math.floor(period - 0.5));
  const len = Math.floor(sr * P.len), out = new Float32Array(len), line = new Float32Array(N);
  let prev = 0, mean = 0, peak = 0;
  for (let i = 0; i < N; i++) { prev = P.bright * (Math.random() * 2 - 1) + (1 - P.bright) * prev; line[i] = prev; mean += prev; }
  mean /= N;
  for (let i = 0; i < N; i++) line[i] -= mean;
  for (let i = 0, idx = 0; i < len; i++) {
    const nx = (idx + 1) % N, a = line[idx];
    out[i] = a;
    line[idx] = P.decay * 0.5 * (a + line[nx]);
    idx = nx;
  }
  for (let i = 0; i < Math.min(len, N * 8); i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] /= peak || 1;
  const buf = ctx.createBuffer(1, len, sr);
  buf.copyToChannel(out, 0);
  const r = { buf, rate: (N + 0.5) / period };
  x.c.ks.set(key, r);
  return r;
}
function pluck(kind) {
  return (ctx, out, at, e, x) => {
    const { buf, rate } = ks(ctx, x, kind, e.m), s = ctx.createBufferSource(), g = ctx.createGain(), end = at + Math.max(0.08, e.d);
    s.buffer = buf;
    s.playbackRate.value = rate;
    g.gain.setValueAtTime(e.v * KS[kind].vol, at);
    release(g, end, 0.06);
    s.connect(g).connect(out);
    s.start(at);
    s.stop(Math.min(at + buf.duration / rate, end + 0.5));
    if (kind === 'bass') { // corpo grave do baixo
      const sg = ctx.createGain();
      env(sg, at, e.v * 0.28, 0.005, 0.5);
      release(sg, end, 0.06);
      osc(ctx, 'sine', midiToHz(e.m), at, end + 0.4, sg);
      sg.connect(out);
    }
  };
}

const INSTR = {
  piano(ctx, out, at, e, x) {
    const f = midiToHz(e.m), sustain = Math.max(0.7, Math.min(4.5, 4.6 - (e.m - 40) * 0.07)), end = at + Math.max(0.1, e.d);
    const fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = 'lowpass';
    fl.frequency.setValueAtTime(Math.min(15000, f * (4 + 10 * e.v)), at);
    fl.frequency.setTargetAtTime(f * 2.5, at + 0.01, sustain * 0.3);
    g.gain.value = 1;
    release(g, end, 0.08);
    fl.connect(g).connect(out);
    [1, 0.5, 0.3, 0.2, 0.12, 0.07].forEach((a, k) => {
      const n = k + 1, fn = f * n * Math.sqrt(1 + 0.0004 * n * n);
      if (fn > 14000) return;
      const pg = ctx.createGain();
      env(pg, at, e.v * a * 0.2, 0.003, sustain / (1 + k * 0.7) / 3);
      pg.connect(fl);
      osc(ctx, 'sine', fn, at, end + 0.6, pg);
      if (k === 0) osc(ctx, 'sine', fn, at, end + 0.6, pg).detune.value = 1.6; // segunda corda, levemente desafinada
    });
    noiseHit(ctx, x, out, at, { f: Math.min(9000, f * 3), q: 0.8, peak: e.v * 0.05, tau: 0.008, len: 0.06 });
  },
  epiano(ctx, out, at, e) { // piano elétrico (FM, timbre de diapasão)
    const f = midiToHz(e.m), end = at + Math.max(0.1, e.d), g = ctx.createGain(), mg = ctx.createGain(), tg = ctx.createGain();
    env(g, at, e.v * 0.2, 0.004, 1.1);
    release(g, end, 0.07);
    mg.gain.setValueAtTime(f * 2.2 * e.v, at);
    mg.gain.setTargetAtTime(f * 0.3, at, 0.25);
    tg.gain.setValueAtTime(f * 0.7 * e.v, at);
    tg.gain.setTargetAtTime(0, at, 0.02);
    const c = osc(ctx, 'sine', f, at, end + 0.5, g);
    osc(ctx, 'sine', f, at, end + 0.5, mg);
    osc(ctx, 'sine', f * 14, at, at + 0.2, tg);
    mg.connect(c.frequency);
    tg.connect(c.frequency);
    g.connect(out);
  },
  box(ctx, out, at, e) { // caixinha de música / celesta
    const f = midiToHz(e.m), g = ctx.createGain(), mg = ctx.createGain(), stop = at + Math.max(1.2, e.d) + 0.3;
    env(g, at, e.v * 0.16, 0.002, 0.45);
    mg.gain.setValueAtTime(f * 1.3 * e.v, at);
    mg.gain.setTargetAtTime(0, at, 0.08);
    const c = osc(ctx, 'sine', f, at, stop, g);
    osc(ctx, 'sine', f * 3.5, at, stop, mg);
    mg.connect(c.frequency);
    g.connect(out);
  },
  bell(ctx, out, at, e) { // sino tubular
    const f = midiToHz(e.m), g = ctx.createGain(), mg = ctx.createGain(), stop = at + Math.max(2.5, e.d) + 0.5;
    env(g, at, e.v * 0.18, 0.002, 1.4);
    mg.gain.setValueAtTime(f * 2 * e.v, at);
    mg.gain.setTargetAtTime(f * 0.2, at, 0.5);
    const c = osc(ctx, 'sine', f, at, stop, g);
    osc(ctx, 'sine', f * 1.4, at, stop, mg);
    mg.connect(c.frequency);
    g.connect(out);
  },
  strings(ctx, out, at, e, x) { // naipe de cordas: três serras levemente desafinadas, com vibrato
    const f = midiToHz(e.m), end = at + Math.max(0.3, e.d), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = 'lowpass';
    fl.frequency.value = Math.max(900, Math.min(3800, f * 4));
    fl.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(e.v * 0.06, at + 0.35);
    release(g, end, 0.3);
    fl.connect(g).connect(out);
    for (const cents of [-9, 0, 8]) {
      const o = osc(ctx, 'sawtooth', f, at, end + 1.5, fl);
      o.detune.value = cents;
      x.lfo.connect(o.detune);
    }
  },
  lead(ctx, out, at, e, x) { // voz guia: timbre de flauta com vibrato que entra depois do ataque
    const f = midiToHz(e.m), end = at + Math.max(0.1, e.d), g = ctx.createGain(), vg = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(e.v * 0.2, at + 0.04);
    release(g, end, 0.05);
    vg.gain.setValueAtTime(0, at);
    vg.gain.linearRampToValueAtTime(14, at + Math.min(0.4, e.d));
    x.vib.connect(vg);
    for (const [n, a] of [[1, 1], [2, 0.18], [3, 0.06]]) {
      const pg = ctx.createGain();
      pg.gain.value = a;
      pg.connect(g);
      vg.connect(osc(ctx, 'sine', f * n, at, end + 0.3, pg).detune);
    }
    g.connect(out);
    noiseHit(ctx, x, out, at, { f: f * 2, q: 2, peak: e.v * 0.025, attack: 0.02, tau: 0.08, len: 0.3 });
  },
  guitar: pluck('guitar'),
  banjo: pluck('banjo'),
  harp: pluck('harp'),
  bass: pluck('bass'),
  kick(ctx, out, at, e, x) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(160, at);
    o.frequency.exponentialRampToValueAtTime(52, at + 0.07);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.3);
    env(g, at, e.v, 0.003, 0.1);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + 0.5);
    noiseHit(ctx, x, out, at, { type: 'highpass', f: 2500, peak: e.v * 0.2, tau: 0.004, len: 0.03 });
  },
  snare(ctx, out, at, e, x) {
    const g = ctx.createGain(), o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, at);
    o.frequency.exponentialRampToValueAtTime(160, at + 0.08);
    env(g, at, e.v * 0.45, 0.002, 0.035);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + 0.2);
    noiseHit(ctx, x, out, at, { type: 'highpass', f: 1400, peak: e.v * 0.6, tau: 0.055, len: 0.35 });
  },
  brush(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { f: 3800, q: 0.6, peak: e.v * 0.4, attack: 0.012, tau: 0.07, len: 0.4 }); },
  hat(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { type: 'highpass', f: 7800, peak: e.v * 0.3, tau: 0.014, len: 0.1 }); },
  ohat(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { type: 'highpass', f: 7000, peak: e.v * 0.25, tau: 0.09, len: 0.6 }); },
  shaker(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { f: 5500, q: 1.2, peak: e.v * 0.3, attack: 0.02, tau: 0.02, len: 0.15 }); },
  tamb(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { f: 8500, q: 2.5, peak: e.v * 0.45, tau: 0.05, len: 0.35 }); },
  sleigh(ctx, out, at, e, x) { for (const d of [0, 0.017, 0.034]) noiseHit(ctx, x, out, at + d, { f: 7600, q: 5, peak: e.v * 0.3, tau: 0.04, len: 0.25 }); },
  crash(ctx, out, at, e, x) { noiseHit(ctx, x, out, at, { type: 'highpass', f: 4200, peak: e.v * 0.4, tau: 0.6, len: 3 }); },
  sticks(ctx, out, at, e, x) {
    noiseHit(ctx, x, out, at, { f: 2800, q: 3, peak: e.v * 0.8, tau: 0.01, len: 0.06 });
    const g = ctx.createGain();
    env(g, at, e.v * 0.15, 0.001, 0.008);
    osc(ctx, 'sine', 2100, at, at + 0.06, g);
    g.connect(out);
  },
};
export const INSTRUMENTS = Object.keys(INSTR);

// Mesa de som: [volume, panorama, envio para a reverberação] por canal.
const MIX = {
  piano: [0.9, -0.12, 0.28], epiano: [0.85, 0.1, 0.22], box: [0.55, 0.3, 0.45], bell: [0.5, -0.3, 0.55],
  strings: [0.75, 0, 0.55], lead: [0.75, 0, 0.3], guitar: [0.8, -0.25, 0.15], banjo: [0.6, 0.3, 0.15],
  harp: [0.75, 0.22, 0.4], bass: [0.85, 0, 0.03], drums: [0.85, 0, 0.1], perc: [0.6, 0.25, 0.18],
};
const CHANNEL = { kick: 'drums', snare: 'drums', hat: 'drums', ohat: 'drums', crash: 'drums', sticks: 'drums', brush: 'perc', shaker: 'perc', tamb: 'perc', sleigh: 'perc' };

// Toca a música a partir de `when` (tempo do AudioContext, em segundos). Retorna o nó de saída e stop().
export function playSong(ctx, song, when, { guide = false, destination = ctx.destination, lookahead = 1.5 } = {}) {
  const c = store(ctx), events = arrange(song, { guide });
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  master.gain.value = 0.9;
  comp.threshold.value = -16;
  comp.knee.value = 10;
  comp.ratio.value = 3;
  comp.attack.value = 0.008;
  comp.release.value = 0.25;
  master.connect(comp).connect(destination);
  const revIn = ctx.createGain(), conv = ctx.createConvolver();
  conv.buffer = c.reverb;
  revIn.connect(conv).connect(master);
  const lfo = ctx.createOscillator(), lfoG = ctx.createGain(), vib = ctx.createOscillator();
  lfo.frequency.value = 5.1;
  lfoG.gain.value = 5;
  lfo.connect(lfoG);
  vib.frequency.value = 5.6;
  lfo.start();
  vib.start();
  const x = { c, lfo: lfoG, vib };
  const chans = {};
  const channel = name => {
    if (chans[name]) return chans[name];
    const [vol, pan, rev] = MIX[name], g = ctx.createGain(), p = ctx.createStereoPanner(), s = ctx.createGain();
    g.gain.value = vol;
    p.pan.value = pan;
    s.gain.value = rev;
    g.connect(p).connect(master);
    p.connect(s).connect(revIn);
    return (chans[name] = g);
  };
  // Agenda aos poucos (1,5 s à frente) para não criar milhares de nós de uma vez.
  let i = 0, timer = null;
  const pump = () => {
    const until = ctx.currentTime + lookahead;
    while (i < events.length && when + events[i].t < until) {
      const e = events[i++], at = when + e.t;
      if (at < ctx.currentTime - 0.02) continue;
      INSTR[e.i](ctx, channel(CHANNEL[e.i] || e.i), at, e, x);
    }
    if (i >= events.length) clearInterval(timer);
  };
  timer = setInterval(pump, 150);
  pump();
  return {
    output: master,
    stop() {
      clearInterval(timer);
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      setTimeout(() => { master.disconnect(); comp.disconnect(); lfo.stop(); vib.stop(); }, 400);
    },
  };
}

// Bipes para calibrar o atraso entre TV e microfone.
export function beeps(ctx, times, destination = ctx.destination) {
  for (const at of times) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.3, at + 0.002);
    g.gain.setValueAtTime(0.3, at + 0.1);
    g.gain.linearRampToValueAtTime(0.0001, at + 0.12);
    osc(ctx, 'square', 1000, at, at + 0.15, g);
    g.connect(destination);
  }
}
