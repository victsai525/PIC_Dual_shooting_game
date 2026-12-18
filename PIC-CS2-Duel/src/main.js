import { Duel, MODE, STATE } from './game/duel.js';
import { COMMAND, MAX_HP, PLAYER_IDS } from './serial/protocol.js';
import { MockSerialService } from './serial/mock-serial.js';
import { WebSerialService } from './serial/web-serial.js';
import { createPlayer, CHARACTERS, SLOTS } from './ui/player.js';
import { ArenaSound } from './ui/sound.js';

const byId = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'start', 'reset', 'round', 'match', 'game-state', 'match-caption', 'match-value', 'match-note', 'notice',
  'simulation-panel', 'hardware-panel', 'debug-panel', 'sim-players', 'hardware-links',
  'fullscreen', 'volume', 'mute', 'feed-status', 'feed-label', 'debug-state', 'debug-p1', 'debug-p2',
  'uart-log', 'baud', 'baud-note', 'clear-log',
].map((id) => [id, byId(id)]));

const arena = ui.match.closest('.arena');
const sound = new ArenaSound();
const renderPlayers = {};
const modeButtons = [...document.querySelectorAll('[data-mode]')];
const outcomeButtons = [...document.querySelectorAll('[data-outcome]')];
const selectControls = {};
const hardwareControls = {};
const picks = {};
const displayed = {};
for (const id of PLAYER_IDS) {
  const pick = byId('pick-' + id);
  picks[id] = pick;
  pick.add(new Option('選擇角色', ''));
  for (const [key, character] of Object.entries(CHARACTERS)) pick.add(new Option(character.name, key));
  pick.onchange = () => { sound.enable(); render(duel); };
}
function bothPicked() {
  return PLAYER_IDS.every(id => picks[id].value);
}
let renderedLog;
let fullscreenError = '';

for (const id of PLAYER_IDS) {
  const { number, theme } = SLOTS[id];
  const name = id.toUpperCase();
  ui['sim-players'].insertAdjacentHTML('beforeend', `
    <div class="device-row ${theme}" data-board="${id}">
      <span class="device-label"><small>P${Number(number)}</small> <span data-identity></span></span>
      <button type="button" data-action="hit" aria-label="${name} 受傷">HIT</button>
      <select data-action="hp" aria-label="${name} 模擬 HP">${Array.from({ length: MAX_HP + 1 }, (_, index) => `<option>${MAX_HP - index}</option>`).join('')}</select>
      <button type="button" data-action="report" aria-label="${name} 回報血量">REPORT HP</button>
      <button type="button" data-action="link"></button>
      <button type="button" data-action="reset" aria-label="${name} PIC Reset">PIC RESET</button>
    </div>`);
  const row = ui['sim-players'].lastElementChild;
  selectControls[id] = Object.fromEntries([...row.querySelectorAll('[data-action]')].map((item) => [item.dataset.action, item]));
  const controls = selectControls[id];
  controls.hit.onclick = () => simulate((service) => service.hit(id));
  controls.report.onclick = () => simulate((service) => service.reportHp(id, Number(controls.hp.value)));
  controls.reset.onclick = () => simulate((service) => service.boardReset(id));
  controls.link.onclick = () => simulate((service) => {
    if (duel.players[id].link === 'connected') void service.disconnect(id);
    else void service.connect(id);
  });

  ui['hardware-links'].insertAdjacentHTML('beforeend', `
    <div class="device-row ${theme}" data-board="${id}">
      <span class="device-label"><small>P${Number(number)}</small> <span data-identity></span></span>
      <span class="hardware-status"></span>
      <button type="button" data-port>CONNECT PORT</button>
      <button type="button" data-hp>GET HP</button>
    </div>`);
  const hardwareRow = ui['hardware-links'].lastElementChild;
  const status = hardwareRow.querySelector('.hardware-status');
  const port = hardwareRow.querySelector('[data-port]');
  const hp = hardwareRow.querySelector('[data-hp]');
  hardwareControls[id] = { status, port, hp };
  port.onclick = () => {
    if (duel.mode !== MODE.HARDWARE) return;
    const link = duel.players[id].link;
    if (link === 'connected') void duel.disconnect(id);
    else if (link !== 'connecting' && link !== 'closing') void duel.connect(id);
  };
  hp.onclick = () => {
    if (duel.mode === MODE.HARDWARE && duel.players[id].link === 'connected') void duel.send(id, COMMAND.GET_HP);
  };
}

function matchText(game) {
  const { state, remaining, result } = game;
  switch (state) {
    case STATE.READY: return ['ROUND STANDBY', 'READY', (bothPicked() ? '雙方就緒，可以開始' : '請先為 P1 和 P2 選擇角色')];
    case STATE.COUNTDOWN: return ['MATCH STARTS IN', String(remaining), '準備開始'];
    case STATE.PLAYING: return game.finishTimer ? ['RESULT PENDING', 'LIVE', '確認雙方血量'] : ['ROUND LIVE', 'FIGHT', '對戰進行中'];
    case STATE.GAME_OVER: return result === 'draw'
      ? ['GAME OVER', 'DRAW', '雙方同時出局']
      : ['GAME OVER', CHARACTERS[displayed[result]].name, 'WINNER · ' + CHARACTERS[displayed[result]].team];
    default: return game.resetting
      ? ['SYNCING', 'RESET', '等待 PIC 回報']
      : game.bothConnected()
        ? ['DEVICE STATUS', 'WAITING', '等待兩台 PIC 就緒']
        : ['DEVICE STATUS', 'OFFLINE', '等待雙方裝置連線'];
  }
}

function renderLogs(game) {
  if (!ui['debug-panel'].open || renderedLog === game.logs[0]) return;
  renderedLog = game.logs[0];
  const rows = game.logs.map(({ id, direction, raw, time }) => {
    const row = document.createElement('li');
    const cells = [time.toISOString().slice(11, 23) + 'Z', id?.toUpperCase() || '—', direction,
      raw.replaceAll('\r', '\\r').replaceAll('\n', '\\n') + (direction === 'RX' ? '\\n' : '')];
    row.dataset.direction = direction;
    for (const cell of cells) {
      const span = document.createElement('span');
      span.textContent = cell;
      row.append(span);
    }
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.textContent = '尚無紀錄';
    rows.push(empty);
  }
  ui['uart-log'].replaceChildren(...rows);
}

function render(game) {
  const { mode, state, players, round, result } = game;
  if (state === STATE.DISCONNECTED) {
    for (const pick of Object.values(picks)) pick.value = '';
  }
  byId('draft').hidden = state !== STATE.READY;
  arena.dataset.state = state;
  const simulation = mode === MODE.SIMULATION;
  const playing = state === STATE.PLAYING && !game.finishTimer;
  for (const id of PLAYER_IDS) {
    const board = players[id];
    const connected = board.link === 'connected';
    const character = picks[id].value || SLOTS[id].preview;
    if (displayed[id] !== character) {
      displayed[id] = character;
      renderPlayers[id] = createPlayer(byId(id), id, character, sound);
      for (const label of document.querySelectorAll(`[data-board="${id}"] [data-identity]`)) {
        label.textContent = CHARACTERS[character].name;
      }
    }
    renderPlayers[id](board, mode, result, state);
    const controls = selectControls[id];
    controls.hit.disabled = !simulation || !connected || !playing || board.hp === 0;
    controls.hp.disabled = controls.report.disabled = !simulation || !connected || !playing;
    controls.reset.disabled = !simulation || !connected || Boolean(game.resetting);
    controls.link.disabled = !simulation;
    controls.link.textContent = connected ? 'DISCONNECT' : 'CONNECT';
    controls.link.setAttribute('aria-label', id.toUpperCase() + (connected ? ' 模擬斷線' : ' 模擬連線'));
    const hardware = hardwareControls[id];
    hardware.status.textContent = (board.detail || board.link.toUpperCase()) +
      (connected ? (board.ready ? ' · PIC READY' : ' · 等待 PIC READY') : '');
    hardware.port.disabled = simulation || ['connecting', 'closing'].includes(board.link);
    hardware.port.textContent = connected ? 'DISCONNECT' : 'CONNECT PORT';
    hardware.port.setAttribute('aria-label', id.toUpperCase() + (connected ? ' 中斷序列埠' : ' 選擇序列埠'));
    hardware.hp.disabled = simulation || !connected;
    ui['debug-' + id].textContent = `${board.link.toUpperCase()} · ${board.hp ?? '–'} HP`;
  }
  for (const button of outcomeButtons) button.disabled = !simulation || !playing;
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  ui['simulation-panel'].hidden = !simulation;
  ui['hardware-panel'].hidden = simulation;
  ui.round.textContent = String(round).padStart(2, '0');
  ui['game-state'].textContent = state;
  ui['game-state'].dataset.state = state;
  ui.match.dataset.state = state;
  ui.match.dataset.winner = result || '';
  const text = matchText(game);
  for (const [index, id] of ['match-caption', 'match-value', 'match-note'].entries()) {
    const value = text[index];
    if (ui[id].textContent !== value) ui[id].textContent = value;
  }
  const online = game.bothConnected();
  ui['feed-status'].dataset.health = online && state !== STATE.DISCONNECTED ? 'good' : 'warn';
  ui['feed-label'].textContent = simulation ? (online ? 'SIMULATION ONLINE' : 'SIMULATION OFFLINE')
    : (online ? 'HARDWARE LINKED' : 'HARDWARE OFFLINE');
  const note = game.notice || fullscreenError;
  ui.notice.hidden = !note;
  if (ui.notice.textContent !== note) ui.notice.textContent = note;
  ui.start.disabled = state !== STATE.READY || !bothPicked();
  ui.reset.disabled = !game.canReset;
  ui['debug-state'].textContent = state;
  ui.baud.disabled = simulation || !game.canSetBaud;
  if (document.activeElement !== ui.baud) ui.baud.value = game.baud;
  ui['baud-note'].textContent = simulation ? '切換到 Hardware 後可設定 Baud Rate。'
    : game.canSetBaud ? '此設定套用至下一次開啟的兩個序列埠。' : '請先中斷兩個序列埠再修改速率。';
  renderLogs(game);
}

const duel = new Duel(render, (cue) => sound.play(cue));

function setMode(mode) {
  if (duel.mode === mode) return;
  if (mode === MODE.HARDWARE) ui['hardware-panel'].open = true;
  duel.selectMode(mode, (events) => mode === MODE.SIMULATION ? new MockSerialService(events) : new WebSerialService(events));
}

function simulate(action) {
  if (duel.mode !== MODE.SIMULATION) return;
  sound.enable();
  action(duel.transport);
}

function start() {
  if (!bothPicked()) return;
  sound.enable();
  duel.start();
}

function mute() {
  sound.enable();
  sound.muted = !sound.muted;
  sound.updateVolume();
  ui.mute.setAttribute('aria-pressed', String(sound.muted));
  ui.mute.setAttribute('aria-label', sound.muted ? '解除靜音' : '靜音');
  ui.mute.title = sound.muted ? '解除靜音 (M)' : '靜音 (M)';
}

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    fullscreenError = '';
  } catch {
    fullscreenError = '瀏覽器無法切換網頁全螢幕，可使用 F11。';
  }
  render(duel);
}

document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement);
  ui.fullscreen.setAttribute('aria-pressed', String(active));
  ui.fullscreen.title = active ? '離開全螢幕 (F)' : '進入全螢幕 (F)';
  ui.fullscreen.setAttribute('aria-label', active ? '離開全螢幕' : '進入全螢幕');
});
ui.start.onclick = start;
ui.reset.onclick = () => void duel.reset();
ui.mute.onclick = mute;
ui.fullscreen.onclick = fullscreen;
ui.volume.oninput = () => {
  sound.enable();
  sound.volume = Number(ui.volume.value) / 100;
  sound.updateVolume();
};
ui['debug-panel'].ontoggle = () => renderLogs(duel);
ui['clear-log'].onclick = () => duel.clearLogs();
ui.baud.onchange = () => {
  if (!duel.setBaud(Number(ui.baud.value))) ui.baud.value = duel.baud;
};
modeButtons.forEach((button) => { button.onclick = () => setMode(button.dataset.mode); });
outcomeButtons.forEach((button) => {
  button.onclick = () => simulate((service) => {
    if (duel.state !== STATE.PLAYING || duel.finishTimer) return;
    PLAYER_IDS.filter((id) => id !== button.dataset.outcome).forEach((id) => service.reportHp(id, 0));
  });
});
document.addEventListener('keydown', (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.target.closest('input, select, textarea, [contenteditable]')) return;
  const action = {
    '1': () => selectControls.p1.hit.click(),
    '2': () => selectControls.p2.hit.click(),
    r: () => ui.reset.click(), f: fullscreen, m: mute,
  }[event.key.toLowerCase()];
  if (action) {
    event.preventDefault();
    action();
  }
});
setMode(MODE.SIMULATION);
