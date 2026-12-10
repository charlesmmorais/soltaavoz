import { $, esc, connect, call, store, clock, sound, confetti, floatReaction, toast } from './common.js';
import { playSong, beeps } from './shared/synth.mjs';
import { parseUltraStar, lineText } from './shared/music.mjs';
import { grade } from './shared/scoring.mjs';

const KEY = 'soltaavoz:tv';
const app = $('#app');
const canvas = $('#stage');
const g = canvas.getContext('2d');
const socket = connect();
let session = store.get(KEY);
let state = null, tvHost = false, qr = null, songs = [], lastEvent = null;

// ---------- áudio ----------
let actx = null, analyser = null, freq = null, player = null, media = null, mediaNode = null, customUrl = null, playingKey = null, syncTimer = null;
function audio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(actx.destination);
    freq = new Uint8Array(analyser.frequencyBinCount);
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
const toCtxTime = serverMs => actx.currentTime + (serverMs - clock.now()) / 1000;

function stopMusic() {
  player?.stop();
  player = null;
  if (media) { media.pause(); }
  clearInterval(syncTimer);
  playingKey = null;
}

function scheduleMusic() {
  const key = state.phase === 'singing' ? state.startAt + ':' + state.songId : null;
  if (key === playingKey) return;
  stopMusic();
  if (!key) return;
  playingKey = key;
  const song = state.song;
  audio();
  const late = clock.now() - state.startAt;
  if (song.synth) {
    if (late > 300) { toast('A música já começou; o som volta na próxima.'); return; }
    player = playSong(actx, song, toCtxTime(state.startAt), { guide: state.guide, destination: analyser });
  } else if (media && customUrl) {
    media.pause();
    media.currentTime = Math.max(0, late / 1000);
    const go = () => media.play().catch(() => toast('Clique na tela para liberar o áudio.', 'bad'));
    if (late < 0) setTimeout(go, -late); else go();
    // Corrige o relógio quando o áudio real atrasa (carregamento, decodificação).
    syncTimer = setInterval(() => {
      if (media.paused || state.phase !== 'singing') return;
      const actual = clock.now() - media.currentTime * 1000;
      if (Math.abs(actual - state.startAt) > 60) socket.emit('sync', { startAt: actual });
    }, 1000);
  } else toast('Carregue de novo o áudio da música própria nesta TV.', 'bad');
}

// ---------- conexão ----------
socket.on('connect', async () => {
  $('#offline').hidden = true;
  if (!songs.length) songs = (await (await fetch('/api/songs')).json()).songs;
  const sala = new URLSearchParams(location.search).get('sala');
  let r;
  if (session?.code && (!sala || sala === session.code)) r = await call(socket, 'resume', { code: session.code, token: session.token, role: 'tv' });
  else if (sala) r = await call(socket, 'resume', { code: sala, role: 'tv' });
  if (!r || r.error) {
    if (r?.error) toast(r.error, 'bad');
    r = await call(socket, 'createTV', {});
    if (r.error) return toast(r.error, 'bad');
  }
  tvHost = r.tvHost;
  session = { code: r.code, token: r.token || (r.tvHost ? session?.token : null) };
  store.set(KEY, session);
  history.replaceState(null, '', '/tv?sala=' + r.code);
  apply(r.state);
  try { qr = await (await fetch('/api/qr?sala=' + r.code)).json(); render(); } catch { /* QR opcional */ }
});
socket.on('disconnect', () => { $('#offline').hidden = false; });
socket.on('state', s => apply(s));
socket.on('sync', ({ startAt }) => { if (state) state.startAt = startAt; });
socket.on('pitch', ({ id, s }) => { const tr = trails[id] ||= []; tr.push(...s); if (tr.length > 400) tr.splice(0, tr.length - 400); });
socket.on('score', d => {
  const live = scores[d.id] ||= { shown: 0 };
  Object.assign(live, d);
  for (const ev of d.notes || []) onNoteEvent(d.id, ev);
});
socket.on('reaction', r => {
  const p = state?.players.find(x => x.id === r.playerId);
  floatReaction(r.emoji, p?.name, p?.color);
  pulse = Math.min(1, pulse + 0.15);
});
socket.on('calibrate', ({ times }) => {
  if (!actx || actx.state !== 'running') { gate.hidden = false; return toast('Clique na TV para ativar o som e calibre de novo.', 'bad'); }
  beeps(actx, times.map(toCtxTime), actx.destination);
  toast('📏 Calibrando: silêncio por 5 segundos…');
});

function apply(s) {
  clock.sync(s.now);
  const prevPhase = state?.phase, prevStart = state?.startAt;
  state = s;
  if (lastEvent === null) lastEvent = s.events.at(-1)?.id || 0;
  for (const e of s.events.filter(e => e.id > lastEvent)) {
    if (e.type === 'join') sound.pop();
    if (e.type === 'host') toast(`👑 ${nameOf(e.playerId)} agora é o anfitrião`);
  }
  lastEvent = s.events.at(-1)?.id ?? lastEvent;
  if (s.phase === 'singing' && (prevPhase !== 'singing' || prevStart !== s.startAt)) { trails = {}; scores = {}; judged = {}; particles = []; }
  if (s.phase === 'results' && prevPhase === 'singing') { sound.win(); confetti(5000); }
  scheduleMusic();
  render();
}
const nameOf = id => state.players.find(p => p.id === id)?.name || '?';
const playerOf = id => state.players.find(p => p.id === id);

// ---------- controles ----------
const gate = $('#sound-gate');
function unlock() { sound.unlock(); try { audio(); } catch { /* sem áudio */ } if (actx?.state === 'running') gate.hidden = true; }
gate.hidden = false;
gate.addEventListener('click', unlock);
addEventListener('pointerdown', unlock);
addEventListener('keydown', e => {
  unlock();
  const k = e.key.toLowerCase();
  if (k === 'm') toast(sound.toggle() ? '🔇 Efeitos desligados' : '🔊 Efeitos ligados');
  else if (k === 'f') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  else if (k === 'enter' && tvHost && state?.phase !== 'singing') act('start');
});
const act = (type, extra = {}) => call(socket, 'act', { type, ...extra }).then(r => { if (r.error) toast(r.error, 'bad'); return r; });
app.addEventListener('click', e => {
  const b = e.target.closest('[data-do],[data-song],[data-diff]');
  if (!b || b.disabled) return;
  if (b.dataset.song) return act('song', { songId: b.dataset.song });
  if (b.dataset.diff) return act('difficulty', { difficulty: b.dataset.diff });
  const what = b.dataset.do;
  if (what === 'file') $('#file-txt').click();
  else if (what === 'guide') act('guide', { guide: !state.guide });
  else act(what);
});

// Música própria: o .txt (UltraStar) vai para a sala; o áudio fica só nesta TV.
let pendingSong = null;
$('#file-txt').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const bytes = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(bytes);
    if (text.includes('�')) text = new TextDecoder('windows-1252').decode(bytes);
    pendingSong = parseUltraStar(text);
    toast(`📄 “${pendingSong.title}” lido. Agora escolha o arquivo de áudio.`);
    $('#file-audio').click();
  } catch (err) { toast(err.message, 'bad'); }
});
$('#file-audio').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !pendingSong) return;
  if (customUrl) URL.revokeObjectURL(customUrl);
  customUrl = URL.createObjectURL(file);
  audio();
  if (!media) { media = new Audio(); media.preload = 'auto'; mediaNode = actx.createMediaElementSource(media); mediaNode.connect(analyser); }
  media.src = customUrl;
  const { title, artist, bpm, notes, lines } = pendingSong;
  const r = await act('custom', { song: { title, artist, bpm, notes, lines } });
  if (!r.error) toast(`🎵 “${title}” pronta para cantar!`);
});

// ---------- telas (HTML) ----------
function render() {
  if (!state) return;
  document.body.dataset.phase = state.phase;
  app.innerHTML = state.phase === 'lobby' ? lobby() : state.phase === 'singing' ? singing() : results();
}

function songCards() {
  const list = [...songs];
  if (state.customTitle) list.push({ id: 'custom', title: state.customTitle, artist: 'Música própria', emoji: '📁', colors: ['#333a66', '#8d93c9'], level: 'Arquivo' });
  return list.map(s => `<button class="song ${state.songId === s.id ? 'on' : ''}" data-song="${s.id}" ${tvHost ? '' : 'disabled'} style="--a:${s.colors[0]};--b:${s.colors[1]}">
    <span class="song-emoji">${s.emoji}</span><b>${esc(s.title)}</b><small>${esc(s.artist)} · ${esc(s.level)}</small></button>`).join('');
}

function lobby() {
  const singers = state.singers.map(id => playerOf(id)).filter(Boolean);
  const diffs = Object.entries(state.difficulties).map(([k, d]) => `<button class="seg ${state.difficulty === k ? 'on' : ''}" data-diff="${k}" ${tvHost ? '' : 'disabled'}>${d.label}</button>`).join('');
  return `<section class="k-lobby">
    <div class="k-left">
      <h1 class="k-logo">Solta<span>a Voz</span></h1>
      <p class="lead">Karaokê em grupo: a TV toca e mostra a letra; o celular vira microfone e avalia sua afinação.</p>
      <div class="songs">${songCards()}</div>
      ${state.uploads && tvHost ? '<button class="ghost file-btn" data-do="file">📁 Carregar música própria (UltraStar .txt + áudio)</button>' : ''}
      <div class="k-row"><div><h3>Dificuldade</h3><div class="segs">${diffs}</div></div>
        <div><h3>Voz guia</h3><button class="seg ${state.guide ? 'on' : ''}" data-do="guide" ${tvHost ? '' : 'disabled'}>${state.guide ? 'Ligada' : 'Desligada'}</button></div></div>
      ${tvHost ? `<div class="row"><button class="primary big" data-do="start" ${singers.length ? '' : 'disabled'}>🎤 Começar (Enter)</button></div>` : ''}
    </div>
    <div class="k-right card">
      <div class="qr">${qr?.svg || '<div class="qr-wait"></div>'}</div>
      <p class="join-url">ou abra no celular <b>${esc((qr?.url || '').replace(/^https?:\/\//, '').replace(/\/?\?sala=.*/, ''))}</b></p>
      <p class="join-code">código <strong>${esc(state.code)}</strong></p>
      <h3>No microfone</h3>
      <div class="mics">${[0, 1].map(i => singers[i] ? `<div class="mic-slot on" style="--c:${singers[i].color}">🎤 ${singers[i].avatar} ${esc(singers[i].name)}</div>` : '<div class="mic-slot">🎤 vaga livre</div>').join('')}</div>
      <ul class="tv-roster">${state.players.map(p => `<li style="--c:${p.color}" class="${p.connected ? '' : 'away'}"><span class="av">${p.avatar}</span>${esc(p.name)}${p.id === state.hostId ? ' 👑' : ''}</li>`).join('') || '<li class="empty">Esperando a galera…</li>'}</ul>
    </div>
  </section>`;
}

function singing() {
  return `<section class="k-sing">
    <header class="k-top"><div class="k-song"><b>${esc(state.song.title)}</b><small>${esc(state.song.artist || '')}</small></div>
      <div class="k-scores">${state.singers.map(id => { const p = playerOf(id); return `<div class="k-score" id="score-${id}" style="--c:${p?.color}"><span class="av">${p?.avatar}</span><div><small>${esc(p?.name)}</small><strong data-score>0</strong></div><span class="combo" data-combo></span><span class="rate" data-rate></span></div>`; }).join('')}</div></header>
    <div class="countdown" id="countdown"></div>
  </section>`;
}

function results() {
  const r = state.results;
  if (!r) return '';
  const cards = r.singers.map((s, i) => {
    const p = playerOf(s.id), gr = grade(s.score);
    return `<div class="k-result" style="--c:${p?.color};--i:${i}"><span class="grade grade-${gr.letter}">${gr.letter}</span>
      <div><b>${p?.avatar} ${esc(p?.name || '?')}</b><strong>${s.score.toLocaleString('pt-BR')}</strong><small>${gr.title} · ${Math.round((s.accuracy || 0) * 100)}% afinado · combo ${s.maxCombo || 0}</small></div></div>`;
  }).join('');
  return `<section class="k-results">
    <h1>${r.singers.length > 1 ? `${esc(nameOf(r.singers[0].id))} venceu o duelo!` : 'Que apresentação!'}</h1>
    <div class="k-result-list">${cards}</div>
    ${r.awards.length ? `<div class="awards tv-awards">${r.awards.map(a => `<div><span>${a.icon}</span><b>${esc(a.title)}</b><small>${esc(nameOf(a.playerId))} · ${esc(a.detail)}</small></div>`).join('')}</div>` : ''}
    <p class="hint">${tvHost ? 'Enter para cantar de novo · ' : ''}${esc(nameOf(state.hostId))} 👑 escolhe a próxima pelo celular</p>
    ${tvHost ? '<div class="row narrow"><button class="ghost" data-do="lobby">🎵 Outra música</button><button class="primary" data-do="start">🔁 Cantar de novo</button></div>' : ''}
  </section>`;
}

// ---------- palco (canvas) ----------
let trails = {}, scores = {}, judged = {}, particles = [], pulse = 0;
const RATE = { perfect: ['Perfeito!', '#ffd166'], good: ['Boa!', '#7ee3c8'] };

function onNoteEvent(id, ev) {
  if (ev.type !== 'note') return;
  (judged[ev.i] ||= {})[id] = ev.ratio;
  const p = playerOf(id), el = document.getElementById('score-' + id);
  if (ev.rating !== 'miss') {
    const n = state.song.notes[ev.i];
    burst(n, p?.color || '#fff', ev.golden ? 40 : ev.rating === 'perfect' ? 18 : 8, ev.golden);
    if (ev.golden) sound.card();
  }
  const rate = el?.querySelector('[data-rate]');
  if (rate && RATE[ev.rating]) { rate.textContent = (ev.golden && ev.rating === 'perfect' ? '🏅 ' : '') + RATE[ev.rating][0]; rate.style.color = RATE[ev.rating][1]; rate.classList.remove('pop'); void rate.offsetWidth; rate.classList.add('pop'); }
}

let W = 0, H = 0, DPR = 1;
function resize() { DPR = devicePixelRatio || 1; W = innerWidth; H = innerHeight; canvas.width = W * DPR; canvas.height = H * DPR; }
addEventListener('resize', resize);
resize();

const AHEAD = 4500, BEHIND = 1200;
let lay = null;
function layout(song) {
  const [lo, hi] = song.range, span = Math.max(8, hi - lo + 4), base = lo - 2;
  const top = H * 0.17, bottom = H * 0.6, nowX = W * 0.22;
  return { top, bottom, nowX, px: (W - nowX - W * 0.03) / AHEAD, base, span, rowH: (bottom - top) / span,
    x: t => nowX + (t - songTime) * ((W - nowX - W * 0.03) / AHEAD), y: p => bottom - ((p - base) / span) * (bottom - top) };
}
let songTime = 0;

function burst(note, color, count, golden) {
  if (!lay) return;
  const x = lay.x(note.end), y = lay.y(note.p);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * (golden ? 7 : 4);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: 1, color: golden && i % 2 ? '#ffd166' : color, r: 2 + Math.random() * 3 });
  }
}

function roundRect(x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }

function drawStage() {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, H);
  if (state?.phase !== 'singing' || !state.song) return;
  const song = state.song;
  songTime = clock.now() - state.startAt;
  lay = layout(song);
  const { top, bottom, nowX, rowH } = lay;

  // Equalizador ao fundo.
  if (analyser) {
    analyser.getByteFrequencyData(freq);
    const bars = 48, bw = W / bars;
    for (let i = 0; i < bars; i++) {
      const v = freq[Math.floor(i * freq.length / bars / 1.4)] / 255;
      g.fillStyle = `hsla(${280 - i * 3}, 90%, 60%, ${0.08 + v * 0.18})`;
      g.fillRect(i * bw + 2, H - v * H * 0.35, bw - 4, v * H * 0.35);
    }
  }
  pulse *= 0.96;

  // Faixa.
  g.fillStyle = 'rgba(255,255,255,0.03)';
  roundRect(W * 0.02, top - 10, W * 0.96, bottom - top + 20, 18); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = 1;
  for (let r = 0; r <= lay.span; r += 2) { const y = bottom - r * rowH; g.beginPath(); g.moveTo(W * 0.02, y); g.lineTo(W * 0.98, y); g.stroke(); }

  // Notas.
  const h = Math.max(10, rowH * 0.9);
  for (const n of song.notes) {
    if (n.end < songTime - BEHIND || n.start > songTime + AHEAD || n.free) continue;
    const x1 = lay.x(n.start), x2 = lay.x(n.end), y = lay.y(n.p) - h / 2;
    const res = judged[n.i];
    g.save();
    if (n.golden) { g.shadowColor = '#ffd166'; g.shadowBlur = 18; }
    const grd = g.createLinearGradient(0, y, 0, y + h);
    if (n.golden) { grd.addColorStop(0, '#fff2b3'); grd.addColorStop(1, '#ffb800'); } else { grd.addColorStop(0, 'rgba(255,255,255,0.34)'); grd.addColorStop(1, 'rgba(255,255,255,0.16)'); }
    g.fillStyle = grd;
    roundRect(x1, y, Math.max(4, x2 - x1), h, h / 2); g.fill();
    if (res) {
      const ids = Object.keys(res);
      ids.forEach((id, k) => {
        const ratio = res[id];
        if (ratio <= 0) return;
        g.globalAlpha = 0.85;
        g.fillStyle = playerOf(id)?.color || '#fff';
        roundRect(x1, y + (k * h) / ids.length, Math.max(4, (x2 - x1) * ratio), h / ids.length, h / 2); g.fill();
      });
    }
    g.restore();
  }

  // Linhas de voz dos cantores.
  for (const id of state.singers) {
    const tr = trails[id];
    if (!tr?.length) continue;
    const color = playerOf(id)?.color || '#fff';
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = color;
    g.shadowColor = color;
    g.lineWidth = 5;
    let prev = null;
    for (const s of tr) {
      if (s.t < songTime - BEHIND - 200 || s.p == null) { prev = null; continue; }
      const x = lay.x(s.t), y = lay.y(s.p);
      if (prev && s.t - prev.t < 160 && Math.abs(s.p - prev.p) < 4) {
        g.shadowBlur = s.h ? 16 : 0;
        g.globalAlpha = s.h ? 1 : 0.55;
        g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(x, y); g.stroke();
      }
      prev = { x, y, t: s.t, p: s.p };
    }
    const last = tr.at(-1);
    if (last?.p != null && songTime - last.t < 250) {
      g.globalAlpha = 1; g.shadowBlur = 24; g.fillStyle = color;
      g.beginPath(); g.arc(nowX, lay.y(last.p), 9 + (last.h ? 4 : 0), 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  // Linha do "agora".
  const lg = g.createLinearGradient(0, top, 0, bottom);
  lg.addColorStop(0, 'rgba(54,224,255,0)'); lg.addColorStop(0.5, `rgba(54,224,255,${0.7 + pulse * 0.3})`); lg.addColorStop(1, 'rgba(54,224,255,0)');
  g.fillStyle = lg;
  g.fillRect(nowX - 2, top - 10, 4, bottom - top + 20);

  // Partículas.
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 0.02;
    g.globalAlpha = Math.max(0, p.life);
    g.fillStyle = p.color;
    g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;

  drawLyrics(song);

  // Progresso.
  const prog = Math.max(0, Math.min(1, songTime / song.duration));
  g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, H - 6, W, 6);
  const pg = g.createLinearGradient(0, 0, W, 0); pg.addColorStop(0, '#ff4fd8'); pg.addColorStop(1, '#36e0ff');
  g.fillStyle = pg; g.fillRect(0, H - 6, W * prog, 6);
}

function drawLyrics(song) {
  const idx = song.lines.findIndex(l => l.end > songTime - 250);
  if (idx < 0) return;
  const cur = song.lines[idx], next = song.lines[idx + 1];
  const size = Math.round(Math.min(W / 22, H / 11));
  const y1 = H * 0.75, y2 = y1 + size * 1.35;
  g.textBaseline = 'middle';
  if (songTime < cur.start - 2500 && idx === 0) {
    g.font = `800 ${size * 0.6}px system-ui, sans-serif`;
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.textAlign = 'center';
    g.fillText('Prepare-se…', W / 2, y1 - size * 1.1);
  }
  drawLine(song, cur, y1, size, true);
  if (next) drawLine(song, next, y2, size * 0.72, false);
}

function drawLine(song, line, y, size, active) {
  g.textAlign = 'left';
  const parts = song.notes.slice(line.from, line.to).map(n => ({ n, text: n.text === '~' ? '' : n.text }));
  g.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
  let widths = parts.map(p => g.measureText(p.text).width);
  let total = widths.reduce((a, b) => a + b, 0);
  if (total > W * 0.94) {
    // Frase longa: diminui a fonte para caber na largura da tela.
    size = Math.floor(size * (W * 0.94) / total);
    g.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
    widths = parts.map(p => g.measureText(p.text).width);
    total = widths.reduce((a, b) => a + b, 0);
  }
  let x = (W - total) / 2;
  parts.forEach((p, i) => {
    const w = widths[i];
    if (!p.text) return;
    // Sílaba “~” estende o preenchimento da anterior.
    let end = p.n.end;
    for (let k = p.n.i + 1; k < line.to && song.notes[k].text === '~'; k++) end = song.notes[k].end;
    const prog = active ? Math.max(0, Math.min(1, (songTime - p.n.start) / (end - p.n.start))) : 0;
    g.fillStyle = active ? '#ffffff' : 'rgba(255,255,255,0.45)';
    g.fillText(p.text, x, y);
    if (prog > 0) {
      g.save();
      g.beginPath(); g.rect(x, y - size, w * prog, size * 2); g.clip();
      const grd = g.createLinearGradient(x, y - size / 2, x, y + size / 2);
      if (p.n.golden) { grd.addColorStop(0, '#fff2b3'); grd.addColorStop(1, '#ffb800'); } else { grd.addColorStop(0, '#ff8af0'); grd.addColorStop(1, '#36e0ff'); }
      g.fillStyle = grd;
      g.shadowColor = p.n.golden ? '#ffd166' : '#ff4fd8';
      g.shadowBlur = 14;
      g.fillText(p.text, x, y);
      g.restore();
    }
    x += w;
  });
}

// Placar, contagem e combo (HTML sobre o canvas).
function updateOverlay() {
  if (state?.phase !== 'singing') return;
  const cd = $('#countdown');
  if (cd) {
    const first = state.song.lines[0]?.start ?? 0;
    const left = -songTime;
    const n = Math.ceil(left / 1000);
    cd.textContent = left > 0 ? (n <= 3 ? n : '') : songTime < Math.min(first, 1500) ? 'Solta a voz!' : '';
    cd.className = 'countdown' + (cd.textContent ? ' show' : '');
  }
  for (const id of state.singers) {
    const el = document.getElementById('score-' + id), s = scores[id];
    if (!el || !s) continue;
    s.shown += (s.score - s.shown) * 0.15;
    el.querySelector('[data-score]').textContent = Math.round(s.shown).toLocaleString('pt-BR');
    el.querySelector('[data-combo]').textContent = s.combo >= 3 ? `🔥 ×${s.combo}` : '';
    el.classList.toggle('hot', s.combo >= 8);
  }
}

(function loop() { drawStage(); updateOverlay(); requestAnimationFrame(loop); })();
