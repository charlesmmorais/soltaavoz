import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteToMidi, fold, parseUltraStar, sanitizeSong, lineText, hzToMidi } from '../public/shared/music.mjs';
import { SONGS, catalog, findSong } from '../public/shared/songs.mjs';
import { detectPitch } from '../public/shared/pitch.mjs';

test('notas e dobra de oitava', () => {
  assert.equal(noteToMidi('C4'), 60);
  assert.equal(noteToMidi('A4'), 69);
  assert.equal(noteToMidi('G3'), 55);
  assert.equal(noteToMidi('F#4'), 66);
  assert.equal(fold(12), 0);
  assert.equal(fold(-12), 0);
  assert.equal(fold(13), 1);
  assert.equal(fold(-1), -1);
  assert.equal(fold(-13), -1);
  assert.ok(Math.abs(hzToMidi(440) - 69) < 1e-9);
});

test('catálogo embutido: letras, tempos e acordes coerentes', () => {
  assert.ok(SONGS.length >= 5);
  for (const s of SONGS) {
    assert.ok(s.notes.length > 20, s.title);
    assert.ok(s.chords.length > 4, s.title);
    assert.ok(s.notes.every((n, i) => n.end > n.start && (i === 0 || n.start >= s.notes[i - 1].start)), `${s.title}: notas fora de ordem`);
    assert.ok(s.notes.some(n => n.golden), `${s.title}: sem nota dourada`);
    assert.ok(s.duration > s.notes.at(-1).end);
    for (const l of s.lines) assert.doesNotMatch(lineText(s, l), /_|~|\s{2}/, `${s.title}: ${lineText(s, l)}`);
  }
  assert.equal(lineText(findSong('estrelinha'), findSong('estrelinha').lines[0]), 'Brilha, brilha, estrelinha,');
  assert.equal(lineText(findSong('noite-feliz'), findSong('noite-feliz').lines[1]), 'Ó Senhor, Deus de amor,');
  assert.ok(catalog().every(c => c.credit && !('notes' in c)));
});

test('lê arquivos UltraStar', () => {
  const txt = ['#TITLE:Teste', '#ARTIST:Alguém', '#BPM:120', '#GAP:1000', ': 0 4 5 Lá', '* 4 4 7 lá', '- 10', 'F 12 2 0 ei', ': 14 4 0  oi', ': 18 2 0 ~', 'E'].join('\n');
  const s = parseUltraStar(txt);
  assert.equal(s.title, 'Teste');
  assert.equal(s.notes.length, 5);
  assert.equal(s.lines.length, 2);
  assert.equal(s.notes[0].start, 1000);
  assert.equal(s.notes[0].end, 1500); // 4 batidas UltraStar a 120 BPM = 500 ms
  assert.equal(s.notes[0].p, 65);
  assert.equal(s.notes[1].golden, true);
  assert.equal(s.notes[2].free, true);
  assert.equal(lineText(s, s.lines[1]), 'ei oi');
  assert.throws(() => parseUltraStar('#TITLE:x\n: 0 1 0 a'), /BPM/);
  assert.throws(() => parseUltraStar('#BPM:100'), /Nenhuma nota/);
});

test('música recebida de cliente é validada', () => {
  const ok = sanitizeSong({ title: '<b>Oi</b>', notes: [{ start: 0, end: 500, p: 60, text: 'oi' }], lines: [{ from: 0, to: 1 }] });
  assert.equal(ok.title, 'bOi/b');
  assert.throws(() => sanitizeSong({ notes: [{ start: 0, end: -1, p: 60 }], lines: [] }), /inválida/);
  assert.throws(() => sanitizeSong({ notes: [{ start: 0, end: 10, p: 60 }], lines: [{ from: 0, to: 5 }] }), /inválida/);
  assert.throws(() => sanitizeSong({ notes: Array(5000).fill({ start: 0, end: 1, p: 60 }), lines: [] }), /grande/);
});

function tone(hz, { sr = 48000, n = 2048, harmonics = [1], noise = 0 } = {}) {
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    harmonics.forEach((a, k) => { v += a * Math.sin((2 * Math.PI * hz * (k + 1) * i) / sr); });
    buf[i] = v * 0.3 + (Math.random() - 0.5) * noise;
  }
  return buf;
}

test('detector de afinação (YIN) acerta vozes sintéticas', () => {
  for (const hz of [98, 147, 220, 330, 523, 784]) {
    const r = detectPitch(tone(hz, { harmonics: [1, 0.6, 0.4, 0.2], noise: 0.02 }), 48000);
    assert.ok(r.hz, `${hz} Hz não detectado`);
    assert.ok(Math.abs(hzToMidi(r.hz) - hzToMidi(hz)) < 0.2, `${hz} Hz → ${r.hz.toFixed(1)} Hz`);
  }
  assert.equal(detectPitch(new Float32Array(2048), 48000).hz, null, 'silêncio');
  const noise = Float32Array.from({ length: 2048 }, () => Math.random() - 0.5);
  assert.equal(detectPitch(noise, 48000).hz, null, 'ruído');
});
