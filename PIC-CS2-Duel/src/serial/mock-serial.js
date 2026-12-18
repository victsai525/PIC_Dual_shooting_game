import { COMMAND, MAX_HP, commandLine, createLineFramer } from './protocol.js';

export class MockSerialService {
  constructor(events) {
    this.events = events;
    this.boards = new Map();
  }

  connect(id) {
    if (this.boards.has(id)) return;
    const board = { hp: MAX_HP, active: false, receive: createLineFramer((raw) => this.events.line(id, raw)) };
    this.boards.set(id, board);
    this.events.status(id, 'connected', 'Mock Serial');
  }

  disconnect(id) {
    this.boards.delete(id);
    this.events.status(id, 'disconnected');
  }

  async send(id, command) {
    const board = this.boards.get(id);
    if (!board) throw new Error('模擬裝置未連線');
    this.events.log(id, 'TX', commandLine(command));
    if (command === COMMAND.RESET) this.boardReset(id);
    if (command === COMMAND.GET_HP) {
      if (!board.active && board.hp === MAX_HP) this.emit(id, 'READY');
      this.emit(id, 'HP:' + board.hp);
    }
    if (command === COMMAND.START) board.active = true;
  }

  emit(id, ...lines) {
    this.boards.get(id)?.receive(new TextEncoder().encode(lines.join('\n') + '\n'));
  }

  hit(id) {
    const board = this.boards.get(id);
    if (!board?.active || board.hp <= 0) return;
    this.emit(id, 'HIT');
    this.reportHp(id, board.hp - 1);
  }

  reportHp(id, hp) {
    const board = this.boards.get(id);
    if (!board || !Number.isInteger(hp) || hp < 0 || hp > MAX_HP) return;
    board.hp = hp;
    this.emit(id, 'HP:' + hp);
    if (hp === 0) this.emit(id, 'DEAD');
  }

  boardReset(id) {
    const board = this.boards.get(id);
    if (!board) return;
    board.hp = MAX_HP;
    board.active = false;
    this.emit(id, 'RESET', 'READY', 'HP:' + MAX_HP);
  }

  dispose() {
    this.boards.clear();
  }
}
