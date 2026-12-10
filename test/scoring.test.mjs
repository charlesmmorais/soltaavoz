import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scorer, grade, MAX_SCORE } from '../public/shared/scoring.mjs';
import { SONGS, findSong } from '../public/shared/songs.mjs';

// Canta a música inteira com uma função que decide a nota (MIDI) a cada quadro de 33 ms.
function perform(song, voice, difficulty = 'normal') {
  const s = new Scorer(song, difficulty);
  const events = [];
  for (let t = 0; t < song.duration; t += 33) {
    const n = song.notes.find(x => t >= x.start && t < x.end);
    events.push(...s.frame(t, voice(n, t)).events);
  }
  events.push(...s.finish());
  return { s, events, sum: s.summary() };
}

test('cantar tudo certinho dá nota S em todas as músicas', () => {
  for (const song of SONGS) {
    const { sum, events } = perform(song, n => (n ? n.p : null));
    assert.ok(sum.score >= 9800 && sum.score <= MAX_SCORE, `${song.title}: ${sum.score}`);
    assert.equal(grade(sum.score).letter, 'S');
    assert.equal(sum.maxCombo, song.notes.filter(n => !n.free).length);
    assert.ok(sum.goldenHits >= 1);
    assert.ok(events.filter(e => e.type === 'note').length === song.notes.length);
  }
});

test('a oitava não importa', () => {
  const song = findSong('estrelinha');
  const low = perform(song, n => (n ? n.p - 12 : null)).sum.score;
  const high = perform(song, n => (n ? n.p + 12.3 : null)).sum.score;
  assert.ok(low >= 9800 && high >= 9800, `${low} / ${high}`);
});

test('silêncio zera e desafinar custa pontos', () => {
  const song = findSong('hino-solta-a-voz');
  assert.equal(perform(song, () => null).sum.score, 0);
  assert.equal(grade(0).letter, 'D');
  const off = perform(song, n => (n ? n.p + 2.5 : null)).sum.score;
  assert.ok(off < 1000, `desafinado: ${off}`);
  // Meio tom fora passa no fácil e no normal, mas não no difícil.
  const half = v => perform(song, n => (n ? n.p + 0.8 : null), v).sum.score;
  assert.ok(half('facil') > 9500);
  assert.ok(half('normal') > 9500);
  assert.ok(half('dificil') < 1000);
});

test('combo quebra quando erra e cantar metade rende nota intermediária', () => {
  const song = findSong('frei-martinho');
  let k = 0;
  const { sum } = perform(song, n => { if (!n) return null; return n.i % 4 === 3 ? null : n.p; });
  assert.ok(sum.maxCombo === 3, `combo ${sum.maxCombo}`);
  const halfSung = perform(song, n => (n && n.i % 2 === 0 ? n.p : null)).sum.score;
  assert.ok(halfSung > 3000 && halfSung < 7000, `metade: ${halfSung}`);
  assert.ok(['B', 'C'].includes(grade(halfSung).letter));
  void k;
});

test('cantar só uma parte de cada nota conta proporcionalmente, com folga de 80%', () => {
  const song = findSong('estrelinha');
  const partial = f => perform(song, (n, t) => (n && (t - n.start) / (n.end - n.start) < f ? n.p : null)).sum.score;
  assert.ok(partial(0.85) > 9500, 'folga');
  const p50 = partial(0.5);
  assert.ok(p50 > 5000 && p50 < 7500, `50%: ${p50}`);
});
