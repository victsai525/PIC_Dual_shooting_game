export const MAX_HP = 3;
export const PLAYER_IDS = ['p1', 'p2'];
export const COMMAND = Object.freeze({ START: 'START', RESET: 'RESET', GET_HP: 'GET_HP' });
export const SERIAL_SETTINGS = Object.freeze({ dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' });
export const DEFAULT_BAUD = 9600;

export function commandLine(command) {
  if (!Object.values(COMMAND).includes(command)) throw new Error('未知的 UART 指令');
  return command + '\n';
}

export function parseReport(raw) {
  const message = raw.trim();
  const hp = /^HP:([0-3])$/.exec(message);
  if (hp) return { type: 'HP', hp: Number(hp[1]) };
  if (['READY', 'HIT', 'DEAD', 'RESET'].includes(message)) return { type: message };
  return null;
}

export function createLineFramer(onLine, onOverflow) {
  const decoder = new TextDecoder();
  let buffer = '';
  let discard = false;
  return (chunk) => {
    for (const character of decoder.decode(chunk, { stream: true })) {
      if (character === '\n') {
        if (!discard) onLine(buffer);
        buffer = '';
        discard = false;
      } else if (!discard) {
        buffer += character;
        if (buffer.length > 512) {
          discard = true;
          onOverflow(buffer);
          buffer = '';
        }
      }
    }
  };
}
