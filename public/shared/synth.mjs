// Acompanhamento sintetizado (Web Audio) para as músicas do catálogo: contagem, bateria leve,
// baixo, acordes e, opcionalmente, a melodia-guia.
import { midiToHz } from './music.mjs';

function voice(ctx, out, { freq, at, dur, type = 'triangle', vol = 0.1, attack = 0.01, release = 0.08 }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.setValueAtTime(vol, Math.max(at + attack, at + dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

let noiseBuffer = null;
function hat(ctx, out, at, vol = 0.05) {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
    const ch = noiseBuffer.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuffer;
  f.type = 'highpass';
  f.frequency.value = 7000;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  s.connect(f).connect(g).connect(out);
  s.start(at);
  s.stop(at + 0.08);
}
function kick(ctx, out, at, vol = 0.5) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(140, at);
  o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + 0.2);
}

// Toca a música a partir de `when` (tempo do AudioContext, em segundos). Retorna o nó de saída e stop().
export function playSong(ctx, song, when, { guide = false, destination = ctx.destination } = {}) {
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(destination);
  const beat = 60 / song.bpm, s = ms => when + ms / 1000;
  // Contagem: cliques nos tempos antes da primeira frase.
  const countBeats = Math.round(song.gap / 1000 / beat);
  for (let b = 0; b < countBeats; b++) voice(ctx, master, { freq: b % song.meter ? 1200 : 1800, at: when + b * beat, dur: 0.05, type: 'square', vol: 0.06, attack: 0.002, release: 0.03 });
  for (const c of song.chords) {
    const at = s(c.start), dur = (c.end - c.start) / 1000;
    const root = 48 + c.root, third = root + (c.quality === 'maj' ? 4 : 3), fifth = root + 7;
    for (let b = 0; b < song.meter; b++) {
      const t = at + b * beat;
      if (b === 0) kick(ctx, master, t);
      hat(ctx, master, t, b === 0 ? 0.05 : 0.035);
      hat(ctx, master, t + beat / 2, 0.02);
      if (b === 0 || (song.meter === 4 && b === 2)) voice(ctx, master, { freq: midiToHz(root - 12), at: t, dur: beat * 1.8, type: 'sine', vol: 0.22, release: 0.15 });
    }
    for (const m of [root, third, fifth]) voice(ctx, master, { freq: midiToHz(m), at, dur, type: 'triangle', vol: 0.035, attack: 0.05, release: 0.2 });
    // Arpejo leve para dar movimento.
    [root + 12, third + 12, fifth + 12, third + 12].forEach((m, i) => {
      const t = at + (i * dur) / 4;
      voice(ctx, master, { freq: midiToHz(m), at: t, dur: Math.min(beat, dur / 4), type: 'sine', vol: 0.025, release: 0.1 });
    });
  }
  if (guide) for (const n of song.notes) voice(ctx, master, { freq: midiToHz(n.p), at: s(n.start), dur: (n.end - n.start) / 1000, type: 'triangle', vol: 0.09, attack: 0.02 });
  return {
    output: master,
    stop() { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => master.disconnect(), 400); },
  };
}

// Bipes para calibrar o atraso entre TV e microfone.
export function beeps(ctx, times, destination = ctx.destination) {
  for (const at of times) voice(ctx, destination, { freq: 1000, at, dur: 0.12, type: 'square', vol: 0.3, attack: 0.002, release: 0.02 });
}
