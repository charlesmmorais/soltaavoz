// Pontuação de um cantor. Recebe quadros (tempo da música, nota MIDI detectada) e devolve eventos.
import { fold } from './music.mjs';

export const DIFFICULTY = {
  facil: { label: 'Fácil', tol: 1.6 },
  normal: { label: 'Normal', tol: 1.0 },
  dificil: { label: 'Difícil', tol: 0.55 },
};
export const MAX_SCORE = 10000;
const NOTE_POOL = 9000, LINE_POOL = 1000;

export const GRADES = [
  [9000, 'S', 'Lenda do palco'],
  [7500, 'A', 'Afinadíssimo'],
  [6000, 'B', 'Mandou bem'],
  [4000, 'C', 'Chuveiro aprovado'],
  [0, 'D', 'Coragem é tudo'],
];
export const grade = score => { const [, letter, title] = GRADES.find(([min]) => score >= min); return { letter, title }; };

export class Scorer {
  constructor(song, difficulty = 'normal') {
    this.song = song;
    this.tol = (DIFFICULTY[difficulty] || DIFFICULTY.normal).tol;
    this.notes = song.notes;
    this.weights = this.notes.map(n => (n.free ? 0 : (n.end - n.start) * (n.golden ? 2 : 1)));
    this.totalWeight = this.weights.reduce((a, b) => a + b, 0) || 1;
    this.stats = this.notes.map(() => ({ frames: 0, hits: 0, ratio: 0 }));
    this.scoredLines = song.lines.filter(l => this.notes.slice(l.from, l.to).some(n => !n.free)).length || 1;
    this.cursor = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.goldenHits = 0;
    this.notesHit = 0;
    this.notesDone = 0;
  }

  // Avança até o tempo t (ms) e registra a nota detectada (MIDI) ou null para silêncio.
  frame(t, midi) {
    const events = [];
    while (this.cursor < this.notes.length && this.notes[this.cursor].end <= t) events.push(...this.close(this.cursor++));
    const n = this.notes[this.cursor];
    let diff = null, target = null;
    if (n && t >= n.start && !n.free) {
      target = n.p;
      const st = this.stats[this.cursor];
      st.frames++;
      if (midi != null) { diff = fold(midi - n.p); if (Math.abs(diff) <= this.tol) st.hits++; }
    }
    return { events, diff, target, note: n && t >= n.start ? this.cursor : -1 };
  }

  finish() {
    const events = [];
    while (this.cursor < this.notes.length) events.push(...this.close(this.cursor++));
    return events;
  }

  close(i) {
    const n = this.notes[i], st = this.stats[i], events = [];
    if (!n.free) {
      st.ratio = st.frames ? Math.min(1, st.hits / st.frames / 0.8) : 0;
      this.score += (NOTE_POOL * this.weights[i] / this.totalWeight) * st.ratio;
      this.notesDone++;
      const rating = st.ratio >= 0.85 ? 'perfect' : st.ratio >= 0.45 ? 'good' : 'miss';
      if (rating === 'miss') this.combo = 0;
      else { this.combo++; this.notesHit++; this.maxCombo = Math.max(this.maxCombo, this.combo); if (n.golden && rating === 'perfect') this.goldenHits++; }
      events.push({ type: 'note', i, ratio: st.ratio, rating, golden: n.golden });
    }
    const line = this.song.lines.find(l => l.to - 1 === i);
    if (line) {
      const scored = this.notes.slice(line.from, line.to).filter(x => !x.free);
      if (scored.length) {
        const avg = scored.reduce((s, x) => s + this.stats[x.i].ratio, 0) / scored.length;
        const bonus = avg >= 0.6 ? (LINE_POOL / this.scoredLines) * avg : 0;
        this.score += bonus;
        events.push({ type: 'line', from: line.from, avg, bonus: Math.round(bonus) });
      }
    }
    this.score = Math.min(MAX_SCORE, this.score);
    return events;
  }

  get accuracy() { return this.notesDone ? this.notesHit / this.notesDone : 0; }
  summary() {
    return { score: Math.round(this.score), combo: this.combo, maxCombo: this.maxCombo, goldenHits: this.goldenHits, accuracy: Math.round(this.accuracy * 100) / 100 };
  }
}
