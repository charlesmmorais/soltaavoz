// Catálogo embutido: melodias e letras em domínio público (ou letras originais do Solta a Voz).
// Notação: "Nota:duração:sílaba" (duração em tempos). "-" no fim junta com a próxima sílaba,
// "_" vira espaço dentro do token, "~" prolonga a sílaba anterior, "R:dur" é pausa e "*" marca nota dourada.
// Transcrições feitas para o jogo; ajuste aqui se a sua família canta diferente.
import { parseNotation } from './music.mjs';

const DEFS = [
  {
    id: 'estrelinha', title: 'Brilha, Brilha, Estrelinha', artist: 'Cantiga popular', emoji: '⭐', colors: ['#3b2bb8', '#ffd166'],
    credit: 'Melodia tradicional francesa (séc. XVIII); letra popular brasileira', level: 'Fácil', key: 'C', bpm: 100, meter: 4, style: 'ninar',
    lines: [
      'C4:1:Bri- C4:1:lha, G4:1:bri- G4:1:lha, A4:1:es- A4:1:tre- G4:1:li- G4:1:nha,',
      'F4:1:Que- F4:1:ro E4:1:ver E4:1:vo- D4:1:cê D4:1:bri- *C4:2:lhar',
      'G4:1:Faz G4:1:de F4:1:con- F4:1:ta E4:1:que_é E4:1:só D4:1:mi- D4:1:nha,',
      'G4:1:Só G4:1:pra F4:1:ti F4:1:i- E4:1:rei E4:1:can- *D4:2:tar',
      'C4:1:Bri- C4:1:lha, G4:1:bri- G4:1:lha, A4:1:es- A4:1:tre- G4:1:li- G4:1:nha,',
      'F4:1:Que- F4:1:ro E4:1:ver E4:1:vo- D4:1:cê D4:1:bri- *C4:2:lhar!',
    ],
  },
  {
    id: 'frei-martinho', title: 'Frei Martinho', artist: 'Cantiga popular', emoji: '🔔', colors: ['#0f7c6f', '#7ee3c8'],
    credit: 'Melodia tradicional francesa (Frère Jacques); versão popular em português', level: 'Fácil', key: 'C', bpm: 104, meter: 4, style: 'folk',
    lines: [
      'C4:1:Frei D4:1:Mar- E4:1:ti- C4:1:nho, C4:1:Frei D4:1:Mar- E4:1:ti- C4:1:nho,',
      'E4:1:dor- F4:1:mes *G4:2:tu? E4:1:dor- F4:1:mes *G4:2:tu?',
      'G4:0.5:Já A4:0.5:to- G4:0.5:cou F4:0.5:o E4:1:si- C4:1:no, G4:0.5:já A4:0.5:to- G4:0.5:cou F4:0.5:o E4:1:si- C4:1:no,',
      'C4:1:dim, G3:1:dim, C4:2:dom, C4:1:dim, G3:1:dim, *C4:2:dom!',
    ],
  },
  {
    id: 'seu-lobato', title: 'Seu Lobato', artist: 'Cantiga popular', emoji: '🦆', colors: ['#c2337a', '#ffb36b'],
    credit: 'Melodia tradicional (Old MacDonald); versão popular brasileira', level: 'Médio', key: 'G', bpm: 116, meter: 4, style: 'country',
    lines: [
      'G4:1:Seu G4:1:Lo- G4:1:ba- D4:1:to E4:1:ti- E4:1:nha_um D4:1:sí- D4:1:tio,',
      'B4:1:i- B4:1:a, A4:1:i- A4:1:a, *G4:2:ô! R:1',
      'D4:1:E G4:1:no G4:1:seu G4:1:sí- D4:1:tio E4:1:ti- E4:1:nha_um D4:1:pa- D4:1:to,',
      'B4:1:i- B4:1:a, A4:1:i- A4:1:a, *G4:2:ô! R:1',
      'D4:0.5:É D4:0.5:quá G4:1:quá D4:0.5:quá D4:0.5:pra G4:1:cá, D4:0.5:é D4:0.5:quá G4:1:quá D4:0.5:quá D4:0.5:pra G4:1:lá,',
      'G4:0.5:é G4:0.5:quá G4:1:cá, G4:0.5:é G4:0.5:quá G4:1:lá, G4:0.5:é G4:0.5:quá G4:0.5:quá G4:0.5:quá G4:1:quá!',
      'G4:1:Seu G4:1:Lo- G4:1:ba- D4:1:to E4:1:ti- E4:1:nha_um D4:1:sí- D4:1:tio,',
      'B4:1:i- B4:1:a, A4:1:i- A4:1:a, *G4:3:ô!',
    ],
  },
  {
    id: 'noite-feliz', title: 'Noite Feliz', artist: 'Franz Gruber', emoji: '🌙', colors: ['#1b2a6b', '#9fc6ff'],
    credit: 'Melodia de Franz Gruber (1818); letra em português de Pedro Sinzig — domínio público', level: 'Difícil', key: 'C', bpm: 104, meter: 3, style: 'valsa',
    lines: [
      'G4:1.5:Noi- A4:0.5:te G4:1:fe- E4:3:liz! G4:1.5:Noi- A4:0.5:te G4:1:fe- E4:3:liz!',
      'D5:2:Ó D5:1:Se- B4:3:nhor, C5:2:Deus C5:1:de_a- G4:3:mor,',
      'A4:2:Po- A4:1:bre- C5:1.5:zi- B4:0.5:nho A4:1:nas- G4:1.5:ceu A4:0.5:em G4:1:Be- E4:3:lém,',
      'A4:2:Eis A4:1:na C5:1.5:la- B4:0.5:pa A4:1:Je- G4:1.5:sus, A4:0.5:nos- G4:1:so E4:3:bem,',
      'D5:2:Dor- D5:1:me_em F5:1.5:paz, D5:0.5:ó B4:1:Je- *C5:3:sus!',
      '*E5:3:Dor- C5:1.5:me_em G4:0.5:paz, E4:1:ó G4:1.5:Je- F4:0.5:~ D4:1:~ *C4:4:sus!',
    ],
  },
  {
    id: 'hino-solta-a-voz', title: 'Hino do Solta a Voz', artist: 'Beethoven + Solta a Voz', emoji: '🎤', colors: ['#7c5cff', '#ff6b8b'],
    credit: 'Melodia da Ode à Alegria, de Beethoven (1824), domínio público; letra original do Solta a Voz', level: 'Médio', key: 'C', bpm: 112, meter: 4, style: 'pop',
    lines: [
      'E4:1:Che- E4:1:gou F4:1:a G4:1:ho- G4:1:ra, F4:1:pe- E4:1:gue D4:1:o C4:1:mi- C4:1:cro- D4:1:fo- E4:1:ne E4:1.5:e D4:0.5:can- D4:2:te!',
      'E4:1:Sol- E4:1:ta F4:1:a G4:1:voz G4:1:que F4:1:a E4:1:ga- D4:1:le- C4:1:ra C4:1:ja- D4:1:mais E4:1:vai D4:1.5:es- C4:0.5:que- *C4:2:cer!',
      'D4:1:Ba- D4:1:te E4:1:pal- C4:1:ma, D4:1:de- E4:0.5:sa- F4:0.5:fi- E4:1:na, C4:1:ri D4:1:da E4:0.5:vi- F4:0.5:da E4:1:e D4:1:vem C4:1:can- D4:1:tar *G3:2:já!',
      'E4:1:To- E4:1:dos F4:1:jun- G4:1:tos G4:1:nes- F4:1:ta E4:1:noi- D4:1:te, C4:1:sol- C4:1:ta D4:1:a E4:1:voz, D4:1.5:vem C4:0.5:bri- *C4:2:lhar!',
    ],
  },
];

export const SONGS = DEFS.map(def => {
  const song = parseNotation(def);
  for (const n of song.notes) n.text = n.text.replace(/_/g, ' ');
  return Object.assign(song, { emoji: def.emoji, colors: def.colors, level: def.level });
});

export const catalog = () => SONGS.map(({ id, title, artist, credit, emoji, colors, level, duration }) => ({ id, title, artist, credit, emoji, colors, level, duration }));
export const findSong = id => SONGS.find(s => s.id === id) || null;
