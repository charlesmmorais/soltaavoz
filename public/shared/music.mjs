// Música: notas, conversões, leitura das músicas (notação própria e formato UltraStar) e acordes.
// Este arquivo roda tanto no servidor (Node) quanto no navegador.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const midiToHz = m => 440 * 2 ** ((m - 69) / 12);
export const hzToMidi = f => 69 + 12 * Math.log2(f / 440);
// Diferença em semitons ignorando a oitava, no intervalo [-6, 6).
export const fold = d => ((((d % 12) + 18) % 12) + 12) % 12 - 6;

export function noteToMidi(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error('Nota inválida: ' + name);
  return (Number(m[3]) + 1) * 12 + NOTE_NAMES.indexOf(m[1]) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

// Notação própria: cada linha é uma frase; tokens "Nota:duração:sílaba".
// A sílaba termina com "-" quando a palavra continua; "~" prolonga a sílaba anterior.
// "R:duração" é pausa; "*" no início marca nota dourada.
export function parseNotation(def) {
  const beat = 60000 / def.bpm;
  const gap = (def.countIn ?? def.meter * 2) * beat;
  const notes = [], lines = [];
  let t = 0;
  def.lines.forEach((line, li) => {
    const from = notes.length;
    for (const token of line.trim().split(/\s+/)) {
      let s = token, golden = false;
      if (s[0] === '*') { golden = true; s = s.slice(1); }
      const [pitch, dur, ...rest] = s.split(':');
      const d = Number(dur);
      if (!(d > 0)) throw new Error(`Duração inválida em "${token}" (${def.title})`);
      if (pitch === 'R') { t += d; continue; }
      const raw = rest.join(':');
      const text = raw === '~' ? '~' : raw.endsWith('-') ? raw.slice(0, -1) : raw + ' ';
      notes.push({ start: gap + t * beat, end: gap + (t + d) * beat - Math.min(60, beat * d * 0.1), p: noteToMidi(pitch), text, golden, line: li });
      t += d;
    }
    if (notes.length > from) lines.push({ from, to: notes.length });
  });
  return finalize({
    id: def.id, title: def.title, artist: def.artist, credit: def.credit, bpm: def.bpm, meter: def.meter, key: def.key, style: def.style, gap,
    beats: t, notes, lines, synth: true, chords: chordsFor(def, notes, gap, t),
  });
}

// Formato UltraStar (texto aberto usado por jogos de karaokê).
export function parseUltraStar(text, extra = {}) {
  const head = {}, notes = [], lines = [];
  let li = 0, from = 0;
  const num = v => parseFloat(String(v ?? '').replace(',', '.'));
  for (const raw of String(text).split(/\r?\n/)) {
    const l = raw.replace(/\s+$/, '');
    if (!l) continue;
    if (l[0] === '#') { const i = l.indexOf(':'); if (i > 0) head[l.slice(1, i).trim().toUpperCase()] = l.slice(i + 1).trim(); continue; }
    const type = l[0];
    if (type === 'E') break;
    if (type === '-') { if (notes.length > from) { lines.push({ from, to: notes.length }); from = notes.length; li++; } continue; }
    if (!':*FRG'.includes(type)) continue;
    const m = /^.\s*(-?\d+)\s+(\d+)\s+(-?\d+)\s?(.*)$/.exec(l);
    if (!m) continue;
    const bpm = num(head.BPM), gap = num(head.GAP) || 0;
    if (!(bpm > 0)) throw new Error('Arquivo sem #BPM válido.');
    const beatMs = 60000 / (bpm * 4);
    notes.push({
      start: gap + Number(m[1]) * beatMs, end: gap + (Number(m[1]) + Number(m[2])) * beatMs, p: 60 + Number(m[3]),
      text: m[4].trim() === '~' ? '~' : m[4], golden: type === '*' || type === 'G', free: type === 'F' || type === 'R', line: li,
    });
  }
  if (notes.length > from) lines.push({ from, to: notes.length });
  if (!notes.length) throw new Error('Nenhuma nota encontrada. O arquivo está no formato UltraStar (.txt)?');
  return finalize({ id: extra.id || 'custom', title: head.TITLE || 'Música própria', artist: head.ARTIST || '', credit: 'Arquivo do usuário', bpm: num(head.BPM), notes, lines, synth: false, custom: true });
}

function finalize(song) {
  song.notes.sort((a, b) => a.start - b.start);
  song.lines = song.lines.map(({ from, to }) => ({ from, to, start: song.notes[from].start, end: song.notes[to - 1].end }));
  song.notes.forEach((n, i) => { n.i = i; });
  const last = song.notes.at(-1).end;
  song.duration = Math.round(last + (song.synth ? 2 * song.meter * 60000 / song.bpm : 2500));
  const ps = song.notes.map(n => n.p);
  song.range = [Math.min(...ps), Math.max(...ps)];
  return song;
}

// Texto da frase para exibição (sílabas unidas; "~" some).
export const lineText = (song, line) => song.notes.slice(line.from, line.to).map(n => (n.text === '~' ? '' : n.text)).join('').trim();

// Acompanhamento automático: para cada compasso, o acorde do campo harmônico maior que mais contém as notas da melodia.
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DEGREES = [[0, 'maj', 0.3], [1, 'min', 0], [2, 'min', -0.3], [3, 'maj', 0.25], [4, 'maj', 0.3], [5, 'min', 0.05]];
function chordsFor(def, notes, gap, beats) {
  const tonic = NOTE_NAMES.indexOf(def.key || 'C');
  const beat = 60000 / def.bpm, bar = (def.meter === 4 ? 2 : def.meter) * beat;
  const chords = [];
  let prev = null;
  for (let start = gap; start < gap + beats * beat; start += bar) {
    const end = start + bar;
    let best = prev, bestScore = 0;
    for (const [deg, quality, bonus] of DEGREES) {
      const root = (tonic + MAJOR[deg]) % 12;
      const pcs = [root, (root + (quality === 'maj' ? 4 : 3)) % 12, (root + 7) % 12];
      let score = 0;
      for (const n of notes) {
        const overlap = Math.min(end, n.end) - Math.max(start, n.start);
        if (overlap > 0 && pcs.includes(((n.p % 12) + 12) % 12)) score += overlap / beat * (((n.p % 12) + 12) % 12 === root ? 1.2 : 1);
      }
      score += bonus + (prev && prev.root === root ? 0.15 : 0);
      if (score > bestScore) { bestScore = score; best = { root, quality }; }
    }
    best ??= { root: tonic, quality: 'maj' };
    chords.push({ start, end, ...best });
    prev = best;
  }
  return chords;
}

// Valida uma música recebida de um cliente (arquivo do usuário) antes de guardar na sala.
export function sanitizeSong(song) {
  if (!song || !Array.isArray(song.notes) || !Array.isArray(song.lines)) throw new Error('Música inválida.');
  if (song.notes.length > 4000 || song.lines.length > 600) throw new Error('Música grande demais.');
  const clean = s => String(s ?? '').replace(/[<>\u0000-\u001f]/g, '').slice(0, 80);
  const notes = song.notes.map((n, i) => {
    const start = Number(n.start), end = Number(n.end), p = Number(n.p);
    if (![start, end, p].every(Number.isFinite) || end <= start || start < 0 || end > 20 * 60000 || p < 20 || p > 110) throw new Error('Nota inválida na música.');
    return { i, start, end, p, text: clean(n.text).slice(0, 24) || '~', golden: Boolean(n.golden), free: Boolean(n.free), line: Number(n.line) | 0 };
  });
  const lines = song.lines.map(l => {
    const from = Number(l.from) | 0, to = Number(l.to) | 0;
    if (from < 0 || to > notes.length || to <= from) throw new Error('Frase inválida na música.');
    return { from, to, start: notes[from].start, end: notes[to - 1].end };
  });
  const ps = notes.map(n => n.p);
  return {
    id: 'custom', title: clean(song.title) || 'Música própria', artist: clean(song.artist), credit: 'Arquivo do usuário', custom: true, synth: false,
    bpm: Number(song.bpm) || 0, notes, lines, duration: Math.min(20 * 60000, notes.at(-1).end + 2500), range: [Math.min(...ps), Math.max(...ps)],
  };
}
