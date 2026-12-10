import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import QRCode from 'qrcode';
import { Server } from 'socket.io';
import { catalog, findSong } from './public/shared/songs.mjs';
import { sanitizeSong } from './public/shared/music.mjs';
import { DIFFICULTY } from './public/shared/scoring.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : undefined; };
const PORT = Number(arg('port') || process.env.PORT) || 3000;
const USE_HTTPS = process.env.HTTPS === '1' || process.argv.includes('--https');
// Músicas próprias (arquivos do usuário) só quando o jogo roda em casa. No Fly, PUBLIC_MODE=1 desliga.
const UPLOADS = process.env.PUBLIC_MODE !== '1';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_SINGERS = 2, MAX_PLAYERS = 12;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(compression());
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'microphone=(self), camera=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'",
  });
  next();
});
app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));
app.get('/tv', (req, res) => res.sendFile(path.join(ROOT, 'public', 'tv.html')));
app.get('/healthz', (req, res) => res.send('ok'));
app.get('/api/songs', (req, res) => res.json({ songs: catalog(), uploads: UPLOADS }));

// ---------- endereços ----------
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return 'localhost';
}
function baseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host)) return `${req.protocol}://${lanAddress()}:${host.split(':')[1] || PORT}`;
  return `${req.protocol}://${host}`;
}
const clientIp = h => String(h.headers['fly-client-ip'] || h.headers['x-forwarded-for'] || h.address || h.ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
const isPrivate = ip => /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80:|fc|fd)/.test(ip);

app.get('/api/qr', async (req, res) => {
  const code = String(req.query.sala || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const url = `${baseUrl(req)}/?sala=${code}`;
  res.json({ url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#120a2e', light: '#ffffff' } }) });
});
app.get('/api/near', (req, res) => {
  const ip = clientIp({ headers: req.headers, ip: req.ip });
  const room = [...rooms.values()].filter(r => r.tvs > 0 && (r.ip === ip || (isPrivate(ip) && isPrivate(r.ip)))).sort((a, b) => b.created - a.created)[0];
  res.json(room ? { code: room.code } : {});
});

// ---------- salas ----------
const rooms = new Map();
const creations = new Map();
const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐯', '🐵', '🐧', '🐨', '🦉', '🐰'];
const COLORS = ['#ffd166', '#5ad1ff', '#ff7aa8', '#7ee38f', '#b69cff', '#ff9a5a', '#4fe3d2', '#e6f07a', '#ff6b6b', '#9fb4ff', '#c4f06b', '#f7a8ff'];
class Fail extends Error {}
const fail = m => { throw new Fail(m); };
const cleanName = s => String(s ?? '').replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);

function newRoom(ip) {
  const now = Date.now();
  const recent = (creations.get(ip) || []).filter(t => now - t < 600000);
  if (recent.length >= 30) fail('Muitas salas criadas. Aguarde alguns minutos.');
  creations.set(ip, [...recent, now]);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join(''); while (rooms.has(code));
  const room = {
    code, ip, created: now, seen: now, tvs: 0, tvToken: null, tokens: new Map(), hostTimer: null,
    players: [], hostId: null, phase: 'lobby', songId: 'estrelinha', custom: null, customTv: null, difficulty: 'normal', guide: false,
    singers: [], startAt: 0, endAt: 0, live: {}, results: null, reactions: {}, calibration: null, nextId: 1, seq: 0, events: [],
  };
  rooms.set(code, room);
  return room;
}
const log = (room, type, data = {}) => { room.events.push({ id: ++room.seq, type, ...data }); if (room.events.length > 20) room.events.shift(); };
const player = (room, id) => room.players.find(p => p.id === id);
const songOf = room => (room.songId === 'custom' ? room.custom : findSong(room.songId));

function addPlayer(room, name) {
  if (room.players.length >= MAX_PLAYERS) fail('Sala cheia.');
  const label = cleanName(name);
  if (!label) fail('Digite seu nome.');
  if (room.players.some(p => p.name.toLowerCase() === label.toLowerCase())) fail('Já tem alguém com esse nome na sala.');
  const used = new Set(room.players.map(p => p.avatar)), colors = new Set(room.players.map(p => p.color));
  const p = { id: 'p' + room.nextId++, name: label, avatar: AVATARS.find(a => !used.has(a)) || '🙂', color: COLORS.find(c => !colors.has(c)) || '#fff', connected: true, best: 0 };
  room.players.push(p);
  room.hostId ??= p.id;
  log(room, 'join', { playerId: p.id });
  return p;
}
function reassignHost(room) {
  const next = room.players.find(p => p.connected && p.id !== room.hostId) || room.players.find(p => p.id !== room.hostId);
  room.hostId = next?.id ?? null;
  if (next) log(room, 'host', { playerId: next.id });
}

function view(room) {
  const song = songOf(room);
  return {
    code: room.code, phase: room.phase, hostId: room.hostId, tvs: room.tvs, tvHost: Boolean(room.tvToken), uploads: UPLOADS,
    players: room.players.map(({ id, name, avatar, color, connected, best }) => ({ id, name, avatar, color, connected, best })),
    songId: room.songId, songMeta: song && { id: song.id, title: song.title, artist: song.artist, credit: song.credit, custom: Boolean(song.custom), duration: song.duration },
    song: room.phase === 'lobby' ? null : song,
    customTitle: room.custom?.title || null,
    difficulty: room.difficulty, difficulties: DIFFICULTY, guide: room.guide,
    singers: room.singers, startAt: room.startAt, endAt: room.endAt, live: room.live, results: room.results,
    events: room.events.slice(-8), now: Date.now(),
  };
}
const emit = room => io.to(room.code).emit('state', view(room));

function startSong(room) {
  const song = songOf(room);
  if (!song) fail('Escolha uma música.');
  if (!room.singers.length) fail('Pelo menos uma pessoa precisa tocar em “Quero cantar”.');
  if (song.custom && !(room.customTv && io.sockets.sockets.get(room.customTv))) fail('O áudio da música própria está na TV que a carregou, e ela não está conectada.');
  room.phase = 'singing';
  room.startAt = Date.now() + 5000; // contagem regressiva de 5 s
  room.endAt = room.startAt + song.duration;
  room.live = Object.fromEntries(room.singers.map(id => [id, { score: 0, combo: 0, maxCombo: 0, goldenHits: 0, accuracy: 0 }]));
  room.results = null;
  room.reactions = {};
  log(room, 'start', { songId: room.songId });
}

function finishSong(room) {
  if (room.phase !== 'singing') return;
  room.phase = 'results';
  const singers = room.singers.map(id => ({ id, ...(room.live[id] || { score: 0 }) })).sort((a, b) => b.score - a.score);
  for (const s of singers) { const p = player(room, s.id); if (p) p.best = Math.max(p.best, s.score); }
  const awards = [];
  const top = (list, key) => list.filter(x => key(x) > 0).sort((a, b) => key(b) - key(a))[0];
  const combo = top(singers, s => s.maxCombo || 0);
  if (combo) awards.push({ icon: '🔥', title: 'Maior combo', playerId: combo.id, detail: `${combo.maxCombo} notas seguidas` });
  const gold = top(singers, s => s.goldenHits || 0);
  if (gold) awards.push({ icon: '🏅', title: 'Ouro puro', playerId: gold.id, detail: `${gold.goldenHits} notas douradas` });
  const tuned = top(singers, s => s.accuracy || 0);
  if (tuned) awards.push({ icon: '🎯', title: 'Afinação certeira', playerId: tuned.id, detail: `${Math.round(tuned.accuracy * 100)}% das notas` });
  const fan = Object.entries(room.reactions).sort((a, b) => b[1] - a[1])[0];
  if (fan) awards.push({ icon: '📣', title: 'Plateia mais animada', playerId: fan[0], detail: `${fan[1]} reações` });
  room.results = { singers, awards, songId: room.songId };
  log(room, 'results');
}

// ---------- servidor ----------
let server;
if (USE_HTTPS) {
  const dir = path.join(ROOT, '.cert');
  let key, cert;
  try { key = fs.readFileSync(path.join(dir, 'key.pem')); cert = fs.readFileSync(path.join(dir, 'cert.pem')); }
  catch {
    const selfsigned = (await import('selfsigned')).default;
    const pems = await selfsigned.generate([{ name: 'commonName', value: 'solta-a-voz.local' }], { days: 825, keySize: 2048, algorithm: 'sha256', extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: lanAddress() }, { type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] }] });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'key.pem'), pems.private);
    fs.writeFileSync(path.join(dir, 'cert.pem'), pems.cert);
    key = pems.private; cert = pems.cert;
  }
  server = https.createServer({ key, cert }, app);
} else server = http.createServer(app);

const io = new Server(server, { maxHttpBufferSize: 600_000, pingInterval: 10000, pingTimeout: 8000 });
const token = () => randomBytes(18).toString('base64url');
const findRoom = code => rooms.get(String(code || '').toUpperCase().trim()) || fail('Sala não encontrada. Confira o código.');

function attach(socket, room, data) {
  socket.join(room.code);
  socket.data = { ...data, code: room.code };
  room.seen = Date.now();
  if (data.role === 'tv') room.tvs++;
  if (data.playerId) { const p = player(room, data.playerId); if (p) p.connected = true; }
  return { code: room.code, playerId: data.playerId || null, role: data.role, tvHost: Boolean(data.tvHost), state: view(room) };
}

function detach(socket) {
  const { code, playerId, role } = socket.data || {};
  const room = rooms.get(code);
  if (!room) return;
  if (role === 'tv') room.tvs = Math.max(0, room.tvs - 1);
  if (room.customTv === socket.id) room.customTv = null;
  if (playerId) {
    const others = [...(io.sockets.adapter.rooms.get(code) || [])].some(id => id !== socket.id && io.sockets.sockets.get(id)?.data.playerId === playerId);
    const p = player(room, playerId);
    if (p && !others) {
      p.connected = false;
      if (room.hostId === playerId) {
        clearTimeout(room.hostTimer);
        room.hostTimer = setTimeout(() => { if (!player(room, room.hostId)?.connected) { reassignHost(room); emit(room); } }, 12000);
      }
    }
  }
  emit(room);
}

io.on('connection', socket => {
  const ip = clientIp({ headers: socket.handshake.headers, address: socket.handshake.address });
  let lastReaction = 0;
  const on = (event, fn) => socket.on(event, async (payload, ack) => {
    try {
      const result = await fn(payload && typeof payload === 'object' ? payload : {});
      if (typeof ack === 'function') ack({ ok: true, ...result });
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      if (typeof ack === 'function') ack({ error: e instanceof Fail ? e.message : 'Algo deu errado. Tente de novo.' });
    }
  });
  const leaveCurrent = () => { if (socket.data.code) { detach(socket); socket.leave(socket.data.code); socket.data = {}; } };
  const roomOf = () => findRoom(socket.data.code);

  on('create', ({ name }) => {
    leaveCurrent();
    const room = newRoom(ip);
    const p = addPlayer(room, name);
    const t = token();
    room.tokens.set(t, p.id);
    const res = attach(socket, room, { role: 'player', playerId: p.id });
    emit(room);
    return { ...res, token: t };
  });
  on('createTV', () => {
    leaveCurrent();
    const room = newRoom(ip);
    room.tvToken = token();
    const res = attach(socket, room, { role: 'tv', tvHost: true });
    emit(room);
    return { ...res, token: room.tvToken };
  });
  on('join', ({ code, name }) => {
    leaveCurrent();
    const room = findRoom(code);
    const p = addPlayer(room, name);
    const t = token();
    room.tokens.set(t, p.id);
    const res = attach(socket, room, { role: 'player', playerId: p.id });
    emit(room);
    return { ...res, token: t };
  });
  on('resume', ({ code, token: t, role }) => {
    leaveCurrent();
    const room = findRoom(code);
    let data;
    if (t && t === room.tvToken) data = { role: 'tv', tvHost: true };
    else if (t && room.tokens.has(t) && player(room, room.tokens.get(t))) data = { role: 'player', playerId: room.tokens.get(t) };
    else if (role === 'tv') data = { role: 'tv', tvHost: false };
    else fail('Sua vaga nesta sala expirou. Entre de novo.');
    const res = attach(socket, room, data);
    emit(room);
    return res;
  });

  on('act', ({ type, songId, difficulty, song, playerId, guide }) => {
    const room = roomOf(), me = socket.data.playerId, isTv = socket.data.role === 'tv';
    const host = socket.data.tvHost || (me && me === room.hostId);
    const needHost = () => host || fail('Só o anfitrião pode fazer isso.');
    const notSinging = () => room.phase !== 'singing' || fail('Espere a música terminar.');
    room.seen = Date.now();
    switch (type) {
      case 'song': needHost(); notSinging(); if (songId !== 'custom' && !findSong(songId)) fail('Música não encontrada.'); if (songId === 'custom' && !room.custom) fail('Carregue a música própria na TV.'); room.songId = songId; break;
      case 'custom':
        if (!UPLOADS) fail('Músicas próprias só funcionam quando o jogo roda em casa.');
        if (!isTv) fail('Carregue a música pela TV, que é quem toca o áudio.');
        notSinging();
        room.custom = sanitizeSong(song);
        room.customTv = socket.id;
        room.songId = 'custom';
        log(room, 'custom', { title: room.custom.title });
        break;
      case 'difficulty': needHost(); if (!DIFFICULTY[difficulty]) fail('Dificuldade inválida.'); room.difficulty = difficulty; break;
      case 'guide': needHost(); room.guide = Boolean(guide); break;
      case 'sing': {
        if (!me) fail('Só jogadores podem cantar.');
        notSinging();
        const i = room.singers.indexOf(me);
        if (i >= 0) room.singers.splice(i, 1);
        else { if (room.singers.length >= MAX_SINGERS) fail('Já tem duas pessoas no microfone. Espere a próxima.'); room.singers.push(me); }
        break;
      }
      case 'kick': needHost(); notSinging(); if (playerId === me) fail('Use “Sair da sala”.'); room.players = room.players.filter(p => p.id !== playerId); room.singers = room.singers.filter(id => id !== playerId); for (const [t, id] of room.tokens) if (id === playerId) room.tokens.delete(t); break;
      case 'leave':
        if (!me) fail('Você não está na sala.');
        room.players = room.players.filter(p => p.id !== me);
        room.singers = room.singers.filter(id => id !== me);
        for (const [t, id] of room.tokens) if (id === me) room.tokens.delete(t);
        if (room.hostId === me) { room.hostId = null; reassignHost(room); }
        detach(socket); socket.leave(room.code); socket.data = {};
        break;
      case 'start': needHost(); notSinging(); startSong(room); break;
      case 'stop': needHost(); finishSong(room); break;
      case 'lobby': needHost(); notSinging(); room.phase = 'lobby'; break;
      default: fail('Ação desconhecida.');
    }
    emit(room);
    return {};
  });

  // ----- canais ao vivo (fora do estado, para não pesar) -----
  socket.on('pitch', data => {
    const room = rooms.get(socket.data.code), me = socket.data.playerId;
    if (!room || room.phase !== 'singing' || !room.singers.includes(me) || !Array.isArray(data?.s)) return;
    socket.to(room.code).volatile.emit('pitch', { id: me, s: data.s.slice(0, 12) });
  });
  socket.on('score', data => {
    const room = rooms.get(socket.data.code), me = socket.data.playerId;
    if (!room || room.phase !== 'singing' || !room.singers.includes(me) || !data) return;
    const n = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
    room.live[me] = { score: Math.round(n(data.score, 10000)), combo: n(data.combo, 5000), maxCombo: n(data.maxCombo, 5000), goldenHits: n(data.goldenHits, 5000), accuracy: n(data.accuracy, 1) };
    const notes = Array.isArray(data.notes) ? data.notes.slice(0, 10) : [];
    socket.to(room.code).emit('score', { id: me, ...room.live[me], notes });
  });
  // A TV corrige o início quando o áudio real atrasa ou adianta.
  socket.on('sync', ({ startAt } = {}) => {
    const room = rooms.get(socket.data.code);
    if (!room || room.phase !== 'singing' || socket.data.role !== 'tv' || !Number.isFinite(startAt) || Math.abs(startAt - room.startAt) > 3000) return;
    if (room.songId === 'custom' && room.customTv !== socket.id) return;
    room.startAt = startAt;
    room.endAt = startAt + songOf(room).duration;
    io.to(room.code).emit('sync', { startAt });
  });
  on('calibrate', () => {
    const room = roomOf();
    if (room.phase === 'singing') fail('Calibre antes de a música começar.');
    if (!room.tvs) fail('Abra a TV para calibrar: os bipes saem dela.');
    const first = Date.now() + 1500;
    const times = Array.from({ length: 6 }, (_, i) => first + i * 700);
    io.to(room.code).emit('calibrate', { by: socket.data.playerId, times });
    return { times };
  });
  on('react', ({ emoji }) => {
    const room = rooms.get(socket.data.code);
    if (!room || !['👏', '🔥', '😍', '😂', '🎉', '🤘'].includes(emoji) || Date.now() - lastReaction < 500) return {};
    lastReaction = Date.now();
    const id = socket.data.playerId;
    if (id && room.phase === 'singing') room.reactions[id] = (room.reactions[id] || 0) + 1;
    io.to(room.code).emit('reaction', { playerId: id || null, emoji });
    return {};
  });

  socket.on('disconnect', () => detach(socket));
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const empty = !io.sockets.adapter.rooms.get(code)?.size;
    if (empty && now - room.seen > 2 * 3600 * 1000) { rooms.delete(code); continue; }
    if (room.phase === 'singing' && now > room.endAt + 2500) { finishSong(room); emit(room); }
  }
}, 250).unref();

server.listen(PORT, '0.0.0.0', () => {
  const proto = USE_HTTPS ? 'https' : 'http';
  console.log(`Solta a Voz pronto!\n  TV e celulares: ${proto}://${lanAddress()}:${PORT}\n  Neste PC:       ${proto}://localhost:${PORT}\n  Músicas próprias: ${UPLOADS ? 'liberadas' : 'desligadas (PUBLIC_MODE)'}`);
  if (!USE_HTTPS) console.log('  Microfone pela rede local exige HTTPS: rode "npm run https".');
});

export { server, rooms };
