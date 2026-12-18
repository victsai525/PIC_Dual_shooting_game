import { commandLine, createLineFramer, SERIAL_SETTINGS } from './protocol.js';

// A transport emits status(id, status, detail), line(id, raw), and log(id, direction, raw).
// A future bridge can implement the same connect/disconnect/send/dispose interface.
export class WebSerialService {
  constructor(events, serial = globalThis.navigator?.serial) {
    this.events = events;
    this.serial = serial;
    this.ports = new Map();
    this.onDisconnect = (event) => {
      for (const [id, entry] of this.ports) {
        if (entry.port === event.port || entry.port === event.target) {
          void this.close(id, entry, 'error', '序列裝置已中斷');
        }
      }
    };
    serial?.addEventListener('disconnect', this.onDisconnect);
  }

  async connect(id, baudRate) {
    if (!this.serial) {
      this.events.status(id, 'error', 'Web Serial 無法使用。請使用本機桌面版 Chrome 或 Edge。');
      return;
    }
    if (this.ports.has(id)) return;
    const entry = { queue: Promise.resolve() };
    this.ports.set(id, entry);
    this.events.status(id, 'connecting');
    try {
      const port = await this.serial.requestPort();
      if (this.ports.get(id) !== entry) return;
      if ([...this.ports.values()].some((other) => other !== entry && other.port === port)) {
        throw new Error('此序列埠已分配給另一位玩家');
      }
      entry.port = port;
      entry.opening = port.open({ baudRate, ...SERIAL_SETTINGS });
      await entry.opening;
      if (this.ports.get(id) !== entry || entry.closing) return;
      const info = port.getInfo();
      this.events.status(id, 'connected', info.bluetoothServiceClassId ? 'Bluetooth SPP' : 'Serial');
      void this.read(id, entry);
    } catch (error) {
      if (error.name === 'NotFoundError') await this.close(id, entry, 'disconnected', '已取消選擇');
      else await this.close(id, entry, 'error', error.message);
    }
  }

  async read(id, entry) {
    const receive = createLineFramer(
      (line) => {
        if (!entry.closing) this.events.line(id, line);
      },
      (raw) => this.events.log(id, 'WARN', 'UART 行過長，已捨棄：' + raw),
    );
    let errorMessage;
    try {
      entry.reader = entry.port.readable.getReader();
      while (!entry.closing) {
        const { value, done } = await entry.reader.read();
        if (done) break;
        receive(value);
      }
    } catch (error) {
      errorMessage = error.message;
    } finally {
      entry.reader?.releaseLock();
      entry.reader = null;
    }
    if (!entry.closing) await this.close(id, entry, 'error', errorMessage || '序列連線已結束');
  }

  send(id, command) {
    const entry = this.ports.get(id);
    if (!entry?.port?.writable || entry.closing) return Promise.reject(new Error('序列埠未連線'));
    const line = commandLine(command);
    const write = entry.queue.then(async () => {
      if (entry.closing) throw new Error('序列埠正在關閉');
      const writer = entry.port.writable.getWriter();
      entry.writer = writer;
      try {
        await writer.write(new TextEncoder().encode(line));
        if (!entry.closing) this.events.log(id, 'TX', line);
      } finally {
        entry.writer = null;
        writer.releaseLock();
      }
    });
    entry.queue = write.catch(() => {});
    return write.catch((error) => {
      void this.close(id, entry, 'error', error.message);
      throw error;
    });
  }

  disconnect(id) {
    const entry = this.ports.get(id);
    return entry ? this.close(id, entry, 'disconnected') : Promise.resolve();
  }

  async close(id, entry, status, detail) {
    if (this.ports.get(id) !== entry || entry.closing) return;
    entry.closing = true;
    this.events.status(id, 'closing');
    try {
      await entry.opening?.catch(() => {});
      await Promise.allSettled([
        entry.reader?.cancel(),
        entry.writer?.abort(),
      ]);
      await entry.queue;
      if (entry.port?.readable || entry.port?.writable) await entry.port.close();
    } catch (error) {
      status = 'error';
      detail = error.message;
    } finally {
      this.ports.delete(id);
      this.events.status(id, status, detail);
    }
  }

  async dispose() {
    this.serial?.removeEventListener('disconnect', this.onDisconnect);
    await Promise.all([...this.ports.keys()].map((id) => this.disconnect(id)));
  }
}
