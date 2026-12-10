import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { io } from 'socket.io-client';

const ask = (s, ev, data) => new Promise(res => s.emit(ev, data, res));
const waitFor = (s, ev, pred = () => true) => new Promise(res => { const f = d => { if (pred(d)) { s.off(ev, f); res(d); } }; s.on(ev, f); });

async function boot(t, port, env = {}) {
  const server = spawn(process.execPath, ['server.mjs', '--port', String(port)], { env: { ...process.env, ...env } });
  t.after(() => server.kill());
  await once(server.stdout, 'data');
  const url = `http://localhost:${port}`;
  const sockets = [];
  const client = () => { const s = io(url, { transports: ['websocket'] }); sockets.push(s); return s; };
  t.after(() => sockets.forEach(s => s.close()));
  return { url, client };
}

test('duelo completo pela rede', async t => {
  const { url, client } = await boot(t, 18392);
  const page = await fetch(url + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /media-src 'self' blob:/);
  const list = await (await fetch(url + '/api/songs')).json();
  assert.ok(list.songs.length >= 5 && list.uploads === true);
  assert.doesNotMatch((await (await fetch(url + '/api/qr?sala=ABCD')).json()).url, /localhost/);

  const tv = client(), a = client(), b = client(), c = client();
  const rt = await ask(tv, 'createTV', {});
  assert.ok(rt.ok && rt.tvHost);
  const code = rt.code;
  const ra = await ask(a, 'join', { code, name: 'Ana' });
  const rb = await ask(b, 'join', { code, name: 'Bia' });
  const rc = await ask(c, 'join', { code, name: 'Caio' });
  assert.equal(ra.state.hostId, ra.playerId, 'primeiro celular vira anfitrião');

  assert.match((await ask(a, 'act', { type: 'start' })).error, /Quero cantar/);
  assert.ok((await ask(a, 'act', { type: 'sing' })).ok);
  assert.ok((await ask(b, 'act', { type: 'sing' })).ok);
  assert.match((await ask(c, 'act', { type: 'sing' })).error, /duas pessoas/);
  assert.match((await ask(b, 'act', { type: 'song', songId: 'noite-feliz' })).error, /anfitrião/);
  assert.ok((await ask(a, 'act', { type: 'song', songId: 'frei-martinho' })).ok);
  assert.ok((await ask(a, 'act', { type: 'difficulty', difficulty: 'facil' })).ok);

  // Música própria: só a TV pode enviar.
  const custom = { title: 'Minha', notes: [{ start: 0, end: 800, p: 60, text: 'lá' }], lines: [{ from: 0, to: 1 }] };
  assert.match((await ask(a, 'act', { type: 'custom', song: custom })).error, /pela TV/);
  assert.ok((await ask(tv, 'act', { type: 'custom', song: custom })).ok);
  assert.ok((await ask(a, 'act', { type: 'song', songId: 'frei-martinho' })).ok);

  const started = waitFor(c, 'state', s => s.phase === 'singing');
  assert.ok((await ask(a, 'act', { type: 'start' })).ok);
  const s = await started;
  assert.equal(s.song.id, 'frei-martinho');
  assert.ok(s.startAt > s.now + 4000, 'contagem regressiva');
  assert.ok(!JSON.stringify(s).includes(ra.token), 'token vazou');
  assert.match((await ask(c, 'calibrate')).error, /antes/);

  // Amostras de voz e placar chegam à TV; quem não canta é ignorado.
  const pitch = waitFor(tv, 'pitch');
  c.emit('pitch', { s: [{ t: 1, p: 60, h: 1 }] });
  a.emit('pitch', { s: [{ t: 10, p: 60.2, h: 1 }] });
  assert.equal((await pitch).id, ra.playerId);
  const score = waitFor(tv, 'score');
  a.emit('score', { score: 8123, combo: 5, maxCombo: 9, goldenHits: 2, accuracy: 0.9, notes: [{ type: 'note', i: 0, rating: 'perfect' }] });
  const sc = await score;
  assert.equal(sc.score, 8123);
  assert.equal(sc.notes.length, 1);
  b.emit('score', { score: 99999, maxCombo: 3, accuracy: 0.5 });
  c.emit('react', { emoji: '🔥' }, () => {});

  // A TV corrige o início quando o áudio atrasa.
  const sync = waitFor(a, 'sync');
  tv.emit('sync', { startAt: s.startAt + 120 });
  assert.equal((await sync).startAt, s.startAt + 120);

  const done = waitFor(tv, 'state', st => st.phase === 'results');
  assert.ok((await ask(a, 'act', { type: 'stop' })).ok);
  const r = (await done).results;
  assert.deepEqual(r.singers.map(x => x.id), [rb.playerId, ra.playerId]);
  assert.equal(r.singers[0].score, 10000, 'placar limitado ao máximo');
  assert.ok(r.awards.some(x => x.title === 'Maior combo' && x.playerId === ra.playerId));
  assert.ok(r.awards.some(x => x.title === 'Plateia mais animada' && x.playerId === rc.playerId));

  // Calibração: a TV recebe os horários dos bipes.
  assert.ok((await ask(a, 'act', { type: 'lobby' })).ok);
  const cal = waitFor(tv, 'calibrate');
  const rcal = await ask(a, 'calibrate');
  assert.equal(rcal.times.length, 6);
  assert.equal((await cal).by, ra.playerId);

  // Reconexão recupera a vaga.
  a.close();
  const a2 = client();
  assert.equal((await ask(a2, 'resume', { code, token: ra.token })).playerId, ra.playerId);
});

test('no modo público, músicas próprias ficam desligadas', async t => {
  const { url, client } = await boot(t, 18393, { PUBLIC_MODE: '1' });
  assert.equal((await (await fetch(url + '/api/songs')).json()).uploads, false);
  const tv = client();
  await ask(tv, 'createTV', {});
  const r = await ask(tv, 'act', { type: 'custom', song: { notes: [], lines: [] } });
  assert.match(r.error, /em casa/);
});
