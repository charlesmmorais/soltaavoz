import { $, esc, connect, call, store, clock, sound, preserveInputs, floatReaction, toast } from './common.js';
import { detectPitch } from './shared/pitch.mjs';
import { hzToMidi, NOTE_NAMES, fold, lineText } from './shared/music.mjs';
import { Scorer, grade } from './shared/scoring.mjs';
import { playSong } from './shared/synth.mjs';

const KEY = 'soltaavoz:phone';
const REACTIONS = ['👏', '🔥', '😍', '😂', '🎉', '🤘'];
const app = $('#app');
const params = new URLSearchParams(location.search);
const canMic = Boolean(navigator.mediaDevices?.getUserMedia && window.isSecureContext);

// Endereço curto: tela grande sem toque vira TV (a menos que já exista uma por perto).
if (params.has('controle')) localStorage.setItem('soltaavoz:controle', '1');
if (params.has('tv')) localStorage.removeItem('soltaavoz:controle');
const bigScreen = innerWidth >= 1000 && navigator.maxTouchPoints === 0;
if (!store.get(KEY) && !params.get('sala') && !params.has('controle') && !localStorage.getItem('soltaavoz:controle') && (bigScreen || params.has('tv'))) {
  let nearCode = null;
  try { nearCode = (await (await fetch('/api/near')).json()).code; } catch { /* segue como TV */ }
  if (!nearCode || params.has('tv')) { location.replace('/tv'); await new Promise(() => {}); }
}

const socket = connect();
let session = store.get(KEY);
let me = null, state = null, songs = [], near = null, lastEvent = 0;
let latency = Number(localStorage.getItem('soltaavoz:latency')) || 150;

// ---------- conexão ----------
socket.on('connect', async () => {
  $('#offline').hidden = true;
  if (!songs.length) try { songs = (await (await fetch('/api/songs')).json()).songs; } catch { /* lista opcional */ }
  if (session?.code) {
    const r = await call(socket, 'resume', { code: session.code, token: session.token });
    if (r.error) { forget(); toast(r.error, 'bad'); render(); lookNear(); } else enter(r);
  } else { render(); lookNear(); }
});
socket.on('disconnect', () => { $('#offline').hidden = false; });
socket.on('state', s => apply(s));
socket.on('sync', ({ startAt }) => { if (state) state.startAt = startAt; });
socket.on('score', d => { if (state?.live) { state.live[d.id] = { ...state.live[d.id], ...d }; renderLive(); } });
socket.on('reaction', r => { const p = state?.players.find(x => x.id === r.playerId); floatReaction(r.emoji, p?.name, p?.color); });
socket.on('calibrate', ({ by, times }) => { if (by === me) runCalibration(times); });

function enter(r) {
  me = r.playerId;
  session = { code: r.code, token: r.token || session?.token };
  store.set(KEY, session);
  history.replaceState(null, '', '/?sala=' + r.code);
  lastEvent = r.state.events.at(-1)?.id || 0;
  apply(r.state);
}
function forget() { store.del(KEY); session = null; state = null; me = null; stopSinging(); history.replaceState(null, '', '/'); }
async function lookNear() {
  if (params.get('sala')) return;
  try { near = await (await fetch('/api/near')).json(); if (near.code && !state) render(); } catch { /* sem TV */ }
}

function apply(s) {
  clock.sync(s.now);
  const prev = state;
  state = s;
  for (const e of s.events.filter(e => e.id > lastEvent)) {
    if (e.type === 'host' && e.playerId === me) toast('👑 Agora você é o anfitrião.');
    if (e.type === 'custom') toast(`📁 A TV carregou “${e.title}”.`);
  }
  lastEvent = s.events.at(-1)?.id || lastEvent;
  if (me && !s.players.some(p => p.id === me)) { forget(); toast('Você saiu da sala.'); render(); return; }
  const singingNow = s.phase === 'singing' && s.singers.includes(me);
  if (singingNow && (prev?.phase !== 'singing' || prev.startAt !== s.startAt)) startSinging();
  if (!singingNow) stopSinging();
  if (s.phase === 'singing' && prev?.phase !== 'singing') navigator.vibrate?.(80);
  if (s.phase === 'results' && prev?.phase === 'singing') sound.win();
  hostMusic();
  render();
}

const meP = () => state?.players.find(p => p.id === me);
const nameOf = id => state.players.find(p => p.id === id)?.name || '?';
const isHost = () => state && me && state.hostId === me;
const amSinger = () => state?.singers.includes(me);

// ---------- microfone ----------
const mic = { ctx: null, stream: null, analyser: null, buf: null, fast: null, fastBuf: null };
async function openMic() {
  if (mic.stream) { if (mic.ctx.state === 'suspended') await mic.ctx.resume(); return true; }
  if (!canMic) { toast('O microfone precisa de HTTPS. Em casa, rode “npm run https” no computador.', 'bad'); return false; }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch { toast('Sem permissão para o microfone. Libere nas configurações do navegador.', 'bad'); return false; }
  mic.ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = mic.ctx.createMediaStreamSource(mic.stream);
  mic.analyser = mic.ctx.createAnalyser();
  mic.analyser.fftSize = 2048;
  mic.fast = mic.ctx.createAnalyser();
  mic.fast.fftSize = 512;
  src.connect(mic.analyser);
  src.connect(mic.fast);
  mic.buf = new Float32Array(mic.analyser.fftSize);
  mic.fastBuf = new Float32Array(mic.fast.fftSize);
  return true;
}
function readMic(threshold) {
  mic.analyser.getFloatTimeDomainData(mic.buf);
  const r = detectPitch(mic.buf, mic.ctx.sampleRate);
  const voiced = r.hz && r.clarity > 0.7 && r.rms > threshold;
  return { midi: voiced ? hzToMidi(r.hz) : null, rms: r.rms };
}
const noteName = m => NOTE_NAMES[((Math.round(m) % 12) + 12) % 12];

// Teste de microfone no saguão.
let testTimer = null, testInfo = { rms: 0, midi: null };
async function toggleTest() {
  if (testTimer) { clearInterval(testTimer); testTimer = null; return render(); }
  if (!(await openMic())) return;
  testTimer = setInterval(() => { testInfo = readMic(0.01); const el = $('#meter'); if (el) { el.style.setProperty('--v', Math.min(1, testInfo.rms * 8)); $('#meter-note').textContent = testInfo.midi ? noteName(testInfo.midi) : '—'; } }, 50);
  render();
}

// Calibração: a TV toca bipes em horários marcados; medimos quando o microfone os ouve.
async function runCalibration(times) {
  if (!(await openMic())) return;
  const hits = [];
  let noise = 0.01, above = false, frames = 0;
  const until = times.at(-1) + 700;
  toast('📏 Ouvindo os bipes da TV… fique em silêncio.');
  await new Promise(resolve => {
    (function tick() {
      mic.fast.getFloatTimeDomainData(mic.fastBuf);
      let s = 0;
      for (const v of mic.fastBuf) s += v * v;
      const rms = Math.sqrt(s / mic.fastBuf.length), now = clock.now();
      if (now < times[0] - 100) { noise = noise * 0.9 + rms * 0.1; frames++; }
      else if (!above && rms > Math.max(0.04, noise * 5)) {
        above = true;
        const at = now - (mic.fastBuf.length / mic.ctx.sampleRate) * 500;
        const target = times.reduce((a, b) => (Math.abs(at - b) < Math.abs(at - a) ? b : a));
        const off = at - target;
        if (off > -50 && off < 650) hits.push(off);
      } else if (above && rms < Math.max(0.02, noise * 2.5)) above = false;
      if (now > until) return resolve();
      requestAnimationFrame(tick);
    })();
  });
  if (hits.length < 3) return toast('Não ouvi os bipes. Aumente o volume da TV e tente de novo.', 'bad');
  hits.sort((a, b) => a - b);
  latency = Math.round(Math.max(0, hits[Math.floor(hits.length / 2)]));
  localStorage.setItem('soltaavoz:latency', latency);
  toast(`✅ Atraso medido: ${latency} ms`);
  render();
}

// Canto: pontuação local, amostras de voz para a TV.
let sing = null;
async function startSinging() {
  stopSinging();
  if (testTimer) { clearInterval(testTimer); testTimer = null; }
  if (!(await openMic())) return;
  const song = state.song;
  sing = { scorer: new Scorer(song, state.difficulty), samples: [], events: [], threshold: 0.015, ambient: [], lastSend: 0, lastScore: 0, cur: { diff: null, target: null, midi: null }, done: false, startKey: state.startAt };
  const center = (song.range[0] + song.range[1]) / 2;
  try { sing.lock = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
  sing.timer = setInterval(() => {
    if (!sing || state.phase !== 'singing') return;
    const t = clock.now() - state.startAt - latency;
    const { midi, rms } = readMic(sing.threshold);
    if (t < 0) {
      // Antes de começar: mede o ruído ambiente (TV tocando) para separar a sua voz.
      sing.ambient.push(rms);
      if (sing.ambient.length > 20) { const a = [...sing.ambient].sort((x, y) => x - y); sing.threshold = Math.max(0.015, a[Math.floor(a.length * 0.6)] * 2.5); }
      return;
    }
    if (sing.done) return;
    const f = sing.scorer.frame(t, midi);
    sing.events.push(...f.events);
    const shown = midi == null ? null : f.target != null ? f.target + fold(midi - f.target) : midi + 12 * Math.round((center - midi) / 12);
    sing.cur = { diff: f.diff, target: f.target, midi };
    sing.samples.push({ t: Math.round(t), p: shown == null ? null : Math.round(shown * 10) / 10, h: f.diff != null && Math.abs(f.diff) <= sing.scorer.tol ? 1 : 0 });
    const now = performance.now();
    if (now - sing.lastSend > 90) { socket.volatile.emit('pitch', { s: sing.samples.splice(0) }); sing.lastSend = now; }
    if (t > song.duration - 1500) { sing.events.push(...sing.scorer.finish()); sing.done = true; }
    if (sing.events.length || now - sing.lastScore > 400 || sing.done) {
      socket.emit('score', { ...sing.scorer.summary(), notes: sing.events.splice(0) });
      sing.lastScore = now;
      if (state.live) state.live[me] = { ...state.live[me], ...sing.scorer.summary() };
    }
    renderTuner();
  }, 33);
}
function stopSinging() {
  if (!sing) return;
  clearInterval(sing.timer);
  sing.lock?.release?.().catch(() => {});
  sing = null;
}

// Sem TV na sala, o celular do anfitrião toca o acompanhamento.
let hostPlayer = null, hostKey = null, hostCtx = null;
function hostMusic() {
  const key = state?.phase === 'singing' && !state.tvs && isHost() && state.song?.synth ? state.startAt : null;
  if (key === hostKey) return;
  hostPlayer?.stop(); hostPlayer = null; hostKey = key;
  if (!key) return;
  hostCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  hostCtx.resume();
  const when = hostCtx.currentTime + (state.startAt - clock.now()) / 1000;
  if (when < hostCtx.currentTime - 0.3) return;
  hostPlayer = playSong(hostCtx, state.song, when, { guide: state.guide });
  toast('🔈 Sem TV: o som sai deste celular.');
}

// ---------- ações ----------
const act = (type, extra = {}) => call(socket, 'act', { type, ...extra }).then(r => { if (r.error) toast(r.error, 'bad'); return r; });
app.addEventListener('click', async e => {
  sound.unlock();
  const b = e.target.closest('[data-do],[data-song],[data-diff],[data-react],[data-kick]');
  if (!b || b.disabled) return;
  if (b.dataset.song) return act('song', { songId: b.dataset.song });
  if (b.dataset.diff) return act('difficulty', { difficulty: b.dataset.diff });
  if (b.dataset.kick) return act('kick', { playerId: b.dataset.kick });
  if (b.dataset.react) { call(socket, 'react', { emoji: b.dataset.react }); navigator.vibrate?.(15); return; }
  const what = b.dataset.do;
  if (what === 'create' || what === 'join' || what === 'near') {
    const name = $('#name')?.value.trim();
    localStorage.setItem('soltaavoz:name', name || '');
    const code = what === 'near' ? near.code : $('#code')?.value.trim().toUpperCase();
    if (what === 'join' && !/^[A-Z]{4}$/.test(code || '')) return toast('Digite o código de 4 letras.', 'bad');
    const r = await call(socket, what === 'create' ? 'create' : 'join', { name, code });
    if (r.error) return toast(r.error, 'bad');
    sound.pop();
    enter(r);
  } else if (what === 'sing') {
    if (!amSinger() && !(await openMic())) return;
    act('sing');
  } else if (what === 'test') toggleTest();
  else if (what === 'calibrate') {
    if (!(await openMic())) return;
    const r = await call(socket, 'calibrate');
    if (r.error) toast(r.error, 'bad');
  } else if (what === 'latency-') { latency = Math.max(0, latency - 20); localStorage.setItem('soltaavoz:latency', latency); render(); }
  else if (what === 'latency+') { latency = Math.min(800, latency + 20); localStorage.setItem('soltaavoz:latency', latency); render(); }
  else if (what === 'share') {
    const url = `${location.origin}/?sala=${state.code}`;
    if (navigator.share) navigator.share({ title: 'Solta a Voz', text: `Bora cantar! Sala ${state.code}`, url }).catch(() => {});
    else { await navigator.clipboard?.writeText(url); toast('Link copiado!'); }
  } else if (what === 'leave') { if (confirm('Sair desta sala?')) { await act('leave'); forget(); render(); } }
  else if (what === 'guide') act('guide', { guide: !state.guide });
  else if (what === 'start') { hostCtx ??= new (window.AudioContext || window.webkitAudioContext)(); hostCtx.resume(); act('start'); }
  else act(what);
});
app.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target.id === 'code' || e.target.id === 'name')) $('[data-do="join"]')?.click(); });
$('#mute').addEventListener('click', () => { sound.unlock(); $('#mute').textContent = sound.toggle() ? '🔇' : '🔊'; });
$('#mute').textContent = sound.muted ? '🔇' : '🔊';

// ---------- telas ----------
function render() {
  $('#room-chip').innerHTML = state ? `<span class="chip">Sala <b>${esc(state.code)}</b></span>` : '';
  preserveInputs(app, () => {
    app.className = 'screen-' + (state?.phase || 'home');
    app.innerHTML = !state ? home() : state.phase === 'lobby' ? lobby() : state.phase === 'singing' ? (amSinger() ? singer() : audience()) : results();
  });
}

function home() {
  const code = params.get('sala') || '';
  return `<section class="card hero">
    <div class="hero-mic" aria-hidden="true">🎤</div>
    <h1>Pega o microfone.<br><span class="grad">Solta a voz.</span></h1>
    <p class="lead">Karaokê em grupo: a TV mostra a letra e as notas; o seu celular escuta você cantar e dá a nota.</p>
    ${near?.code && !code ? `<button class="near" data-do="near">📺 TV encontrada aqui perto · entrar na sala <b>${esc(near.code)}</b></button>` : ''}
    <label>Seu nome<input id="name" maxlength="18" autocomplete="nickname" enterkeyhint="go" value="${esc(localStorage.getItem('soltaavoz:name') || '')}" placeholder="Nome artístico"></label>
    <label>Código da sala<input id="code" class="code-input" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="go" placeholder="ABCD" value="${esc(code)}"></label>
    <div class="row"><button class="primary" data-do="join">Entrar</button><button class="ghost" data-do="create">✨ Criar sala</button></div>
    <p class="hint">Na TV ou no computador, abra <b>${esc(location.host)}</b> e escaneie o QR code. <a href="/tv">Usar este aparelho como TV</a></p>
  </section>`;
}

function lobby() {
  const host = isHost(), singing = amSinger(), full = state.singers.length >= 2 && !singing;
  const list = [...songs];
  if (state.customTitle) list.push({ id: 'custom', title: state.customTitle, artist: 'Música própria (na TV)', emoji: '📁', colors: ['#333a66', '#8d93c9'], level: 'Arquivo' });
  const songList = list.map(s => `<button class="song-row ${state.songId === s.id ? 'on' : ''}" data-song="${s.id}" ${host ? '' : 'disabled'} style="--a:${s.colors[0]};--b:${s.colors[1]}"><span>${s.emoji}</span><b>${esc(s.title)}</b><small>${esc(s.level)}</small></button>`).join('');
  const diffs = Object.entries(state.difficulties).map(([k, d]) => `<button class="seg ${state.difficulty === k ? 'on' : ''}" data-diff="${k}" ${host ? '' : 'disabled'}>${d.label}</button>`).join('');
  return `<section class="card">
    <div class="room-code"><div><small>Código da sala</small><strong>${esc(state.code)}</strong></div><button class="ghost" data-do="share">📤 Convidar</button></div>
    <button class="sing-btn ${singing ? 'on' : ''}" data-do="sing" ${full ? 'disabled' : ''}>${singing ? '🎤 Você está no microfone · toque para sair' : full ? '🎤 Microfones ocupados (2/2)' : '🎤 Quero cantar'}</button>
    ${canMic ? '' : '<p class="warn">⚠️ Este endereço não é HTTPS, então o navegador bloqueia o microfone. Você pode assistir e reagir; para cantar em casa, rode <b>npm run https</b> no computador.</p>'}
    ${singing ? `<div class="mic-tools">
      <button class="ghost sm" data-do="test">${testTimer ? '⏹ Parar teste' : '🎙️ Testar microfone'}</button>
      <button class="ghost sm" data-do="calibrate" ${state.tvs ? '' : 'disabled'}>📏 Calibrar atraso</button>
      ${testTimer ? '<div class="meter" id="meter"><i></i><span id="meter-note">—</span></div>' : ''}
      <div class="latency"><span>Atraso da TV: <b>${latency} ms</b></span><button class="ghost sm" data-do="latency-">−</button><button class="ghost sm" data-do="latency+">+</button></div>
    </div>` : ''}
    <h3>Música ${host ? '' : `· ${esc(nameOf(state.hostId))} escolhe`}</h3>
    <div class="song-list">${songList}</div>
    <h3>Dificuldade</h3><div class="segs">${diffs}</div>
    ${host ? `<div class="row"><button class="ghost" data-do="guide">${state.guide ? '🎶 Voz guia: ligada' : '🎶 Voz guia: desligada'}</button>
      <button class="primary big" data-do="start" ${state.singers.length ? '' : 'disabled'}>▶ Começar</button></div>
      ${state.singers.length ? '' : '<p class="hint">Alguém precisa tocar em “Quero cantar”.</p>'}`
      : `<p class="waiting"><span class="dots"></span> Aguardando ${esc(nameOf(state.hostId))} começar…</p>`}
    ${state.tvs ? '<p class="hint">📺 TV conectada.</p>' : `<a class="tvlink" href="/tv?sala=${esc(state.code)}" target="_blank" rel="noopener">📺 Abrir o palco numa TV ou computador</a>`}
    <ul class="roster">${state.players.map(p => `<li style="--c:${p.color}" class="${p.connected ? '' : 'away'}"><span class="av">${p.avatar}</span><span class="nm">${esc(p.name)}${p.id === me ? ' <em>(você)</em>' : ''}</span>${state.singers.includes(p.id) ? '🎤' : ''}${p.id === state.hostId ? '👑' : ''}${p.best ? `<span class="tag">${p.best.toLocaleString('pt-BR')}</span>` : ''}${host && p.id !== me ? `<button class="x" data-kick="${p.id}" aria-label="Remover ${esc(p.name)}">✕</button>` : ''}</li>`).join('')}</ul>
    <button class="link" data-do="leave">Sair da sala</button>
  </section>`;
}

function currentLine() {
  const song = state.song, t = clock.now() - state.startAt;
  const idx = song.lines.findIndex(l => l.end > t - 250);
  return idx < 0 ? null : { line: song.lines[idx], next: song.lines[idx + 1], t };
}

function singer() {
  return `<section class="sing">
    <p class="song-title">${esc(state.song.title)}</p>
    <div class="my-score"><strong data-myscore>0</strong><span data-mycombo></span></div>
    <div class="tuner" data-tuner><div class="tuner-scale"><i></i></div><b data-needle></b><span data-hint>Prepare-se…</span></div>
    <p class="lyric" data-lyric></p><p class="lyric next" data-next></p>
    <p class="hint">Segure o celular perto da boca. Oitava não importa: cante no seu tom.</p>
    <div class="duel" data-duel></div>
    ${isHost() ? '<button class="link" data-do="stop">Encerrar música</button>' : ''}
  </section>`;
}

function audience() {
  return `<section class="sing audience">
    <p class="song-title">${esc(state.song.title)}</p>
    <p class="lyric" data-lyric></p><p class="lyric next" data-next></p>
    <div class="duel" data-duel></div>
    <h3>Anime quem está cantando</h3>
    <div class="reactions big">${REACTIONS.map(r => `<button data-react="${r}" aria-label="Reagir ${r}">${r}</button>`).join('')}</div>
    ${isHost() ? '<button class="link" data-do="stop">Encerrar música</button>' : ''}
  </section>`;
}

function results() {
  const r = state.results;
  if (!r) return '<section class="card"><p>Calculando…</p></section>';
  const mine = r.singers.find(s => s.id === me);
  const gr = mine && grade(mine.score);
  return `<section class="card result">
    ${mine ? `<div class="grade grade-${gr.letter}">${gr.letter}</div><h1>${gr.title}</h1><p class="big-num">${mine.score.toLocaleString('pt-BR')} pontos</p>` : `<div class="trophy">🎤</div><h1>${r.singers.length > 1 ? `${esc(nameOf(r.singers[0].id))} venceu o duelo!` : 'Que apresentação!'}</h1>`}
    <ol class="rank">${r.singers.map(s => { const p = state.players.find(x => x.id === s.id); return `<li style="--c:${p?.color}"><span class="av">${p?.avatar || '?'}</span>${esc(p?.name || '?')}<b class="pts">${s.score.toLocaleString('pt-BR')}</b></li>`; }).join('')}</ol>
    ${r.awards.length ? `<div class="awards">${r.awards.map(a => `<div><span>${a.icon}</span><b>${esc(a.title)}</b><small>${esc(nameOf(a.playerId))} · ${esc(a.detail)}</small></div>`).join('')}</div>` : ''}
    ${isHost() ? '<div class="row"><button class="ghost" data-do="lobby">🎵 Outra música</button><button class="primary big" data-do="start">🔁 De novo</button></div>' : `<p class="waiting"><span class="dots"></span> ${esc(nameOf(state.hostId))} escolhe a próxima…</p>`}
  </section>`;
}

// Atualizações rápidas durante a música (sem redesenhar a tela).
function renderLive() {
  const duel = $('[data-duel]');
  if (!duel || !state?.live) return;
  duel.innerHTML = state.singers.map(id => { const p = state.players.find(x => x.id === id), l = state.live[id] || {}; return `<span style="--c:${p?.color}">${p?.avatar} ${esc(p?.name)} <b>${Math.round(l.score || 0).toLocaleString('pt-BR')}</b>${l.combo >= 3 ? ` 🔥${l.combo}` : ''}</span>`; }).join('');
}
function renderLyrics() {
  if (state?.phase !== 'singing') return;
  const el = $('[data-lyric]');
  if (!el) return;
  const cur = currentLine();
  if (!cur) { el.textContent = ''; $('[data-next]').textContent = ''; return; }
  const song = state.song;
  el.innerHTML = song.notes.slice(cur.line.from, cur.line.to).map(n => n.text === '~' ? '' : `<span class="${cur.t >= n.end ? 'done' : cur.t >= n.start ? 'now' : ''}">${esc(n.text)}</span>`).join('');
  $('[data-next]').textContent = cur.next ? lineText(song, cur.next) : '';
  const left = state.startAt - clock.now();
  if (left > 0 && $('[data-hint]')) $('[data-hint]').textContent = `Começa em ${Math.ceil(left / 1000)}…`;
}
function renderTuner() {
  if (!sing) return;
  const s = sing.scorer.summary();
  const sc = $('[data-myscore]');
  if (sc) sc.textContent = s.score.toLocaleString('pt-BR');
  const co = $('[data-mycombo]');
  if (co) co.textContent = s.combo >= 3 ? `🔥 ×${s.combo}` : '';
  const tuner = $('[data-tuner]');
  if (!tuner) return;
  const { diff, target, midi } = sing.cur;
  const needle = $('[data-needle]'), hint = $('[data-hint]');
  if (target == null) { needle.style.opacity = 0.2; hint.textContent = midi != null ? '…espere a próxima nota' : 'Respira…'; tuner.dataset.state = ''; return; }
  if (diff == null) { needle.style.opacity = 0.3; hint.textContent = `Cante: ${noteName(target)}`; tuner.dataset.state = 'silent'; return; }
  needle.style.opacity = 1;
  needle.style.left = `${50 + Math.max(-3, Math.min(3, diff)) * (50 / 3)}%`;
  const ok = Math.abs(diff) <= sing.scorer.tol;
  tuner.dataset.state = ok ? 'ok' : 'off';
  hint.textContent = ok ? 'Na nota! ✨' : diff < 0 ? 'Mais agudo ↑' : 'Mais grave ↓';
}
(function loop() { renderLyrics(); requestAnimationFrame(loop); })();
setInterval(renderLive, 300);
