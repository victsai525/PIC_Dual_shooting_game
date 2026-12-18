import { COMMAND, DEFAULT_BAUD, MAX_HP, parseReport, PLAYER_IDS } from '../serial/protocol.js';

export const STATE = Object.freeze({
  DISCONNECTED: 'DISCONNECTED', READY: 'READY', COUNTDOWN: 'COUNTDOWN',
  PLAYING: 'PLAYING', GAME_OVER: 'GAME_OVER',
});
export const MODE = Object.freeze({ SIMULATION: 'simulation', HARDWARE: 'hardware' });

function player() {
  return { link: 'disconnected', detail: '', ready: false, hp: null, hit: 0, dead: false };
}

export class Duel {
  constructor(onChange, onSound, { countdownMs = 1000, drawMs = 250 } = {}) {
    this.onChange = onChange;
    this.onSound = onSound;
    this.countdownMs = countdownMs;
    this.drawMs = drawMs;
    this.baud = DEFAULT_BAUD;
    this.session = 0;
    this.players = {};
    this.logs = [];
    this.hitSequence = 0;
  }

  selectMode(mode, createTransport) {
    this.clearTimers();
    const session = ++this.session;
    void this.transport?.dispose();
    this.mode = mode;
    this.state = STATE.DISCONNECTED;
    this.players = { p1: player(), p2: player() };
    this.round = 1;
    this.roundStarted = false;
    this.remaining = 0;
    this.result = null;
    this.resetting = null;
    this.requiresReset = false;
    this.notice = '';
    const safe = (callback) => (...args) => {
      if (session === this.session) callback(...args);
    };
    this.transport = createTransport({
      line: safe((id, raw) => this.receive(id, raw)),
      status: safe((id, status, detail) => this.link(id, status, detail)),
      log: safe((id, direction, raw) => this.log(id, direction, raw)),
    });
    this.log(null, 'SYS', mode === MODE.SIMULATION ? 'Simulation Mode' : 'Hardware Mode');
    if (mode === MODE.SIMULATION) PLAYER_IDS.forEach((id) => this.connect(id));
  }

  publish() {
    this.onChange(this);
  }

  log(id, direction, raw, publish = true) {
    this.logs.unshift({ id, direction, raw, time: new Date() });
    if (this.logs.length > 250) this.logs.pop();
    if (publish) this.publish();
  }

  clearLogs() {
    this.logs = [];
    this.publish();
  }

  setBaud(value) {
    if (!this.canSetBaud || !Number.isInteger(value) || value < 300 || value > 3_000_000) return false;
    this.baud = value;
    this.publish();
    return true;
  }

  get canSetBaud() {
    return PLAYER_IDS.every((id) => ['disconnected', 'error'].includes(this.players[id].link));
  }

  get canReset() {
    return Boolean(!this.resetting && this.bothConnected());
  }

  bothConnected() {
    return PLAYER_IDS.every((id) => this.players[id].link === 'connected');
  }

  connect(id) {
    return this.transport.connect(id, this.baud);
  }

  disconnect(id) {
    return this.transport.disconnect(id);
  }

  send(id, command) {
    const session = this.session;
    return this.transport.send(id, command).catch((error) => {
      if (session === this.session) this.log(id, 'WARN', command + ' 傳送失敗：' + error.message);
      return false;
    }).then((result) => result !== false);
  }

  link(id, status, detail = '') {
    const board = this.players[id];
    const wasConnected = board.link === 'connected';
    Object.assign(board, { link: status, detail });
    if (status !== 'connected') Object.assign(board, { ready: false, hp: null, hit: 0, dead: false });
    this.log(id, status === 'error' ? 'WARN' : 'SYS', [status, detail].filter(Boolean).join(' · '), false);
    if (wasConnected && status !== 'connected') {
      if (this.state === STATE.GAME_OVER) {
        this.notice = '裝置已斷線。重新連線後可重置比賽。';
      } else {
        if (this.resetting || [STATE.COUNTDOWN, STATE.PLAYING].includes(this.state)) {
          this.requiresReset = true;
          this.notice = '裝置已斷線。請重新連線，再按 RESET MATCH。';
        }
        this.state = STATE.DISCONNECTED;
      }
      this.clearTimers();
      this.resetting = null;
      this.remaining = 0;
    }
    if (this.state === STATE.GAME_OVER) {
      if (this.bothConnected()) this.notice = '';
    } else if (status === 'error' && !this.requiresReset) {
      this.notice = detail;
    }
    this.refreshStandby();
    this.publish();
    if (status === 'connected') void this.send(id, COMMAND.GET_HP);
  }

  refreshStandby() {
    if ([STATE.COUNTDOWN, STATE.PLAYING, STATE.GAME_OVER].includes(this.state)) return;
    const eligible = this.bothConnected() && PLAYER_IDS.every((id) => {
      const { ready, hp } = this.players[id];
      return ready && hp === MAX_HP;
    });
    this.state = eligible && !this.resetting && !this.requiresReset ? STATE.READY : STATE.DISCONNECTED;
    if (this.state === STATE.READY) this.notice = '';
  }

  clearTimers() {
    clearTimeout(this.countdownTimer);
    clearTimeout(this.finishTimer);
    clearTimeout(this.resetTimer);
    for (const id of PLAYER_IDS) clearTimeout(this.players[id]?.deadTimer);
    this.countdownTimer = this.finishTimer = this.resetTimer = null;
  }

  start() {
    if (this.state !== STATE.READY) return;
    this.state = STATE.COUNTDOWN;
    this.remaining = 3;
    this.onSound('count');
    this.publish();
    const deadline = Date.now() + 3 * this.countdownMs;
    const tick = () => {
      if (this.state !== STATE.COUNTDOWN) return;
      this.remaining = Math.max(0, Math.ceil((deadline - Date.now()) / this.countdownMs));
      if (!this.remaining) {
        void this.begin();
        return;
      }
      this.onSound('count');
      this.publish();
      this.countdownTimer = setTimeout(tick, Math.max(1, deadline - (this.remaining - 1) * this.countdownMs - Date.now()));
    };
    this.countdownTimer = setTimeout(tick, this.countdownMs);
  }

  async begin() {
    const session = this.session;
    const round = this.round;
    this.state = STATE.PLAYING;
    this.roundStarted = true;
    const sends = PLAYER_IDS.map((id) => this.send(id, COMMAND.START));
    this.onSound('start');
    this.publish();
    const results = await Promise.all(sends);
    if (session === this.session && round === this.round && results.includes(false) &&
        [STATE.PLAYING, STATE.GAME_OVER].includes(this.state)) {
      this.clearTimers();
      this.requiresReset = true;
      this.result = null;
      this.state = STATE.DISCONNECTED;
      this.notice = 'START 傳送失敗。確認連線後請按 RESET MATCH。';
      this.publish();
    }
  }

  async reset(initiator = null) {
    if (this.resetting) {
      if (initiator && this.resetting.has(initiator)) {
        this.resetting.set(initiator, true);
        this.players[initiator].hp = null;
        this.players[initiator].ready = false;
      }
      return;
    }
    if (!this.bothConnected() && !initiator) return;
    this.clearTimers();
    if (this.roundStarted) this.round += 1;
    this.roundStarted = false;
    this.remaining = 0;
    this.result = null;
    this.notice = '等待裝置確認 RESET 與 3 HP…';
    this.state = STATE.DISCONNECTED;
    this.requiresReset = true;
    this.resetting = new Map();
    const reset = this.resetting;
    for (const id of PLAYER_IDS) {
      const board = this.players[id];
      Object.assign(board, { ready: false, hit: 0, dead: false });
      if (board.link === 'connected') board.hp = null;
      reset.set(id, id === initiator);
    }
    this.publish();
    this.resetTimer = setTimeout(() => {
      this.resetting = null;
      this.notice = 'RESET 確認逾時。請檢查兩塊 PIC 後重試。';
      this.log(null, 'WARN', this.notice);
    }, 3000);
    const peers = PLAYER_IDS.filter((id) => id !== initiator && this.players[id].link === 'connected');
    const results = await Promise.all(peers.map((id) => this.send(id, COMMAND.RESET)));
    if (reset === this.resetting && (results.includes(false) || !this.bothConnected())) {
      clearTimeout(this.resetTimer);
      this.resetting = null;
      this.notice = '兩塊裝置需要重新同步。請確認連線後按 RESET MATCH。';
      this.publish();
    }
  }

  completeReset() {
    if (!this.resetting || !this.bothConnected() || !PLAYER_IDS.every((id) => {
      const { ready, hp } = this.players[id];
      return this.resetting.get(id) && ready && hp === MAX_HP;
    })) return;
    clearTimeout(this.resetTimer);
    this.resetting = null;
    this.requiresReset = false;
    this.refreshStandby();
  }

  receive(id, raw) {
    this.log(id, 'RX', raw, false);
    const report = parseReport(raw);
    if (report && this.players[id].link === 'connected') this.applyReport(id, report);
    else if (!report && raw.trim()) this.log(id, 'WARN', '未知的 UART 訊息', false);
    this.completeReset();
    this.refreshStandby();
    this.publish();
  }

  applyReport(id, report) {
    const board = this.players[id];
    if (report.type === 'RESET') {
      const alreadyReady = this.state === STATE.READY && !this.requiresReset;
      if (!alreadyReady && !this.resetting?.get(id)) void this.reset(id);
      return;
    }
    if (this.resetting && !this.resetting.get(id)) return;
    if (report.type === 'READY') {
      if ([STATE.DISCONNECTED, STATE.READY].includes(this.state)) board.ready = true;
      return;
    }
    if (this.state === STATE.GAME_OVER || this.state === STATE.COUNTDOWN) return;
    if (this.state !== STATE.PLAYING) {
      if (report.type === 'HP') board.hp = report.hp;
      return;
    }
    if (report.type === 'HIT') {
      if (board.hp > 0) {
        board.hit = ++this.hitSequence;
        this.onSound('hit');
      }
    } else if (report.type === 'DEAD') {
      if (board.dead) return;
      board.dead = true;
      if (board.hp !== 0) {
        board.deadTimer = setTimeout(() => {
          if (board.hp !== 0) {
            this.log(id, 'WARN', '收到 DEAD，尚無 HP:0。請求實際血量。');
            void this.send(id, COMMAND.GET_HP);
          }
        }, this.drawMs);
      }
    } else if (report.type === 'HP') {
      // Latch zero until RESET. A late positive report cannot revive an eliminated PIC.
      if (board.hp === 0 || board.hp === report.hp) return;
      if (report.hp < board.hp) board.hit = ++this.hitSequence;
      board.hp = report.hp;
      if (report.hp === 0) {
        clearTimeout(board.deadTimer);
        this.queueResult();
      }
    }
  }

  queueResult() {
    const bothZero = PLAYER_IDS.every((id) => this.players[id].hp === 0);
    if (bothZero) {
      this.finish();
    } else if (!this.finishTimer) {
      this.finishTimer = setTimeout(() => this.finish(), this.drawMs);
    }
  }

  finish() {
    if (this.state !== STATE.PLAYING) return;
    clearTimeout(this.finishTimer);
    this.finishTimer = null;
    this.result = PLAYER_IDS.find((id) => this.players[id].hp > 0) || 'draw';
    this.state = STATE.GAME_OVER;
    this.log(null, 'SYS', this.result === 'draw' ? 'DRAW' : this.result.toUpperCase() + ' WINNER', false);
    this.onSound('finish');
    this.publish();
  }
}
