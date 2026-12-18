import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Duel, MODE, STATE } from '../src/game/duel.js';
import { MockSerialService } from '../src/serial/mock-serial.js';
import { WebSerialService } from '../src/serial/web-serial.js';
import { createLineFramer, parseReport } from '../src/serial/protocol.js';

function simulation(t) {
  const game = new Duel(() => {}, () => {}, { countdownMs: 5, drawMs: 20 });
  game.selectMode(MODE.SIMULATION, (events) => new MockSerialService(events));
  t.after(() => game.clearTimers());
  return game;
}

async function until(predicate) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail('Timed out waiting for expected state');
    await wait(5);
  }
}

test('separate newline framing, partial data, CRLF and overlong-line recovery', () => {
  const lines = [];
  const dropped = [];
  const encode = (raw) => new TextEncoder().encode(raw);
  const receive = createLineFramer((line) => lines.push(line), (line) => dropped.push(line));
  receive(encode('RE'));
  assert.deepEqual(lines, []);
  receive(encode('ADY\r\nHP:2\nHI'));
  receive(encode('T\n' + 'x'.repeat(520) + 'HP:0\nHP:3\n'));
  assert.deepEqual(lines, ['READY\r', 'HP:2', 'HIT', 'HP:3']);
  assert.equal(dropped.length, 1);
  assert.deepEqual(lines.map(parseReport), [{ type: 'READY' }, { type: 'HP', hp: 2 }, { type: 'HIT' }, { type: 'HP', hp: 3 }]);
  for (const invalid of ['HP:4', 'HP:-1', 'HP:02', 'HP:2HIT', 'START']) assert.equal(parseReport(invalid), null);
});

test('simulation counts down, treats HP as absolute and concludes just once', async (t) => {
  const game = simulation(t);
  const transport = game.transport;
  assert.equal(game.state, STATE.READY);
  assert.equal(game.players.p1.hp, 3);
  assert.equal(game.players.p2.hp, 3);
  transport.emit('p1', 'HIT', 'DEAD');
  assert.equal(game.players.p1.hit, 0);
  game.start();
  game.start();
  transport.emit('p1', 'HP:0', 'HIT');
  assert.equal(game.players.p1.hp, 3);
  assert.equal(game.remaining, 3);
  await until(() => game.state === STATE.PLAYING);
  assert.equal(game.logs.filter(({ raw }) => raw === 'START\n').length, 2);
  transport.emit('p1', 'HIT');
  assert.equal(game.players.p1.hp, 3);
  transport.hit('p1');
  assert.equal(game.players.p1.hp, 2);
  const hit = game.players.p1.hit;
  transport.reportHp('p1', 2);
  assert.equal(game.players.p1.hp, 2);
  assert.equal(game.players.p1.hit, hit);
  transport.reportHp('p1', 0);
  transport.emit('p1', 'HP:2', 'DEAD', 'HP:0');
  await until(() => game.state === STATE.GAME_OVER);
  assert.equal(game.result, 'p2');
  transport.reportHp('p2', 0);
  assert.equal(game.result, 'p2');
  assert.equal(game.players.p2.hp, 3);
  assert.equal(game.logs.filter(({ direction, raw }) => direction === 'SYS' && raw.endsWith(' WINNER')).length, 1);
  transport.disconnect('p1');
  assert.equal(game.result, 'p2');
  assert.equal(game.state, STATE.GAME_OVER);
  game.connect('p1');
  await game.reset();
  assert.equal(game.state, STATE.READY);
  assert.equal(game.players.p1.hp, 3);
  assert.equal(game.players.p2.hp, 3);
  assert.equal(game.round, 2);
  transport.emit('p1', 'RESET', 'READY', 'HP:3');
  assert.equal(game.state, STATE.READY);
});

test('draw, physical reset and recovery after losing one link', async (t) => {
  const game = simulation(t);
  game.start();
  await until(() => game.state === STATE.PLAYING);
  game.transport.reportHp('p1', 0);
  game.transport.reportHp('p2', 0);
  assert.equal(game.result, 'draw');
  assert.equal(game.state, STATE.GAME_OVER);
  game.transport.boardReset('p1');
  assert.equal(game.state, STATE.READY);
  game.start();
  game.transport.disconnect('p2');
  assert.equal(game.state, STATE.DISCONNECTED);
  assert.equal(game.players.p2.hp, null);
  assert.match(game.notice, /斷線/);
  game.connect('p2');
  assert.equal(game.state, STATE.DISCONNECTED);
  await game.reset();
  assert.equal(game.state, STATE.READY);
});

test('hardware waits for two READY and HP snapshots, checks DEAD, and ignores stale simulation events', async (t) => {
  const game = simulation(t);
  const retired = game.transport;
  let events;
  const sent = [];
  game.selectMode(MODE.HARDWARE, (callbacks) => {
    events = callbacks;
    return {
      connect() {}, disconnect() {}, dispose() {},
      async send(id, command) { sent.push([id, command]); },
    };
  });
  retired.events.status('p1', 'connected');
  retired.events.line('p1', 'HP:3');
  assert.equal(game.players.p1.hp, null);
  events.status('p1', 'connected');
  events.status('p2', 'connected');
  for (const id of ['p1', 'p2']) events.line(id, 'HP:3');
  events.line('p1', 'READY');
  assert.equal(game.state, STATE.DISCONNECTED);
  events.line('p2', 'READY');
  assert.equal(game.state, STATE.READY);
  game.start();
  await until(() => game.state === STATE.PLAYING);
  events.line('p1', 'HIT');
  events.line('p1', 'DEAD');
  assert.equal(game.players.p1.dead, true);
  assert.equal(game.players.p1.hp, 3);
  await until(() => game.logs.some(({ raw }) => raw.includes('尚無 HP:0')));
  assert.equal(game.state, STATE.PLAYING);
  assert.deepEqual(sent.at(-1), ['p1', 'GET_HP']);
  events.line('p1', 'HP:0');
  await until(() => game.state === STATE.GAME_OVER);
  await game.reset();
  for (const id of ['p1', 'p2']) {
    events.line(id, 'READY');
    events.line(id, 'HP:3');
  }
  assert.equal(game.state, STATE.DISCONNECTED);
  assert.equal(game.players.p1.hp, null);
  for (const id of ['p1', 'p2']) {
    events.line(id, 'RESET');
    events.line(id, 'READY');
    events.line(id, 'HP:3');
  }
  assert.equal(game.state, STATE.READY);
});

function fakePort() {
  return {
    sent: [],
    getInfo() { return { bluetoothServiceClassId: 'spp' }; },
    async open(settings) {
      this.settings = settings;
      this.readable = new ReadableStream({ start: (controller) => { this.controller = controller; } });
      this.writable = new WritableStream({ write: (data) => this.sent.push(new TextDecoder().decode(data)) });
    },
    emit(text) { this.controller.enqueue(new TextEncoder().encode(text)); },
    async close() { this.readable = null; this.writable = null; },
  };
}

test('Web Serial keeps two separate streams, sends LF and releases disconnected ports', async () => {
  const serial = new EventTarget();
  const left = fakePort();
  const right = fakePort();
  const choices = [left, left, right];
  serial.requestPort = async () => choices.shift();
  const statuses = [];
  const lines = [];
  const service = new WebSerialService({
    status: (...args) => statuses.push(args), line: (...args) => lines.push(args), log() {},
  }, serial);
  await service.connect('p1', 9600);
  await service.connect('p2', 9600);
  assert.equal(statuses.at(-1)[1], 'error');
  assert.equal(left.settings.dataBits, 8);
  await service.connect('p2', 19200);
  assert.equal(right.settings.baudRate, 19200);
  left.emit('HP:');
  right.emit('READY\n');
  left.emit('2\r\n');
  await until(() => lines.length === 2);
  assert.deepEqual(lines, [['p2', 'READY'], ['p1', 'HP:2\r']]);
  await Promise.all([service.send('p1', 'GET_HP'), service.send('p1', 'RESET'), service.send('p2', 'START')]);
  assert.deepEqual(left.sent, ['GET_HP\n', 'RESET\n']);
  assert.deepEqual(right.sent, ['START\n']);
  serial.dispatchEvent(Object.assign(new Event('disconnect'), { port: right }));
  await until(() => statuses.at(-1)[1] === 'error');
  assert.equal(right.readable, null);
  assert.ok(left.readable);
  await service.dispose();
  assert.equal(left.readable, null);
});
