const net = require('node:net');
const { EventEmitter } = require('node:events');

const HEADER_SIZE = 12;
const MAX_DIMENSION = 8192;
const MAX_FRAME_BYTES = 64 * 1024 * 1024;

function createDirectModeServer(options = {}) {
  const events = new EventEmitter();
  const host = options.host ?? '127.0.0.1';
  let port = options.port ?? 8767;
  let server = null;
  let started = false;
  let client = null;
  let pending = Buffer.alloc(0);

  function getState() {
    return {
      status: started ? 'running' : 'stopped',
      host,
      port,
      clients: client ? 1 : 0
    };
  }

  function resetClient() {
    client = null;
    pending = Buffer.alloc(0);
  }

  function fail(error) {
    events.emit('server-error', error);
    if (client) {
      client.destroy();
    }
    resetClient();
  }

  function handleData(chunk) {
    if (!client) {
      return;
    }
    pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
    while (pending.length >= HEADER_SIZE) {
      if (pending.toString('ascii', 0, 4) !== 'NOVA') {
        fail(new Error('Invalid Nova VR direct-mode frame header'));
        return;
      }
      const width = pending.readUInt32LE(4);
      const height = pending.readUInt32LE(8);
      const frameBytes = width * height * 4;
      if (
        width === 0
        || height === 0
        || width > MAX_DIMENSION
        || height > MAX_DIMENSION
        || frameBytes > MAX_FRAME_BYTES
      ) {
        fail(new Error('Invalid Nova VR direct-mode frame size'));
        return;
      }
      const frameLength = HEADER_SIZE + frameBytes;
      if (pending.length < frameLength) {
        return;
      }
      const data = Buffer.from(pending.subarray(HEADER_SIZE, frameLength));
      pending = pending.subarray(frameLength);
      events.emit('frame', { data, width, height });
    }
    if (pending.length === 0) {
      pending = Buffer.alloc(0);
    }
  }

  function handleConnection(socket) {
    if (!started || client) {
      socket.destroy();
      return;
    }
    client = socket;
    pending = Buffer.alloc(0);
    socket.on('data', handleData);
    socket.on('error', (error) => {
      if (client === socket) {
        events.emit('server-error', error);
        resetClient();
      }
    });
    socket.on('close', () => {
      if (client === socket) {
        resetClient();
      }
    });
  }

  async function start() {
    if (started) {
      return getState();
    }
    server = net.createServer(handleConnection);
    started = true;
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        started = false;
        server = null;
        reject(error);
      };
      server.once('error', onError);
      server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
      });
    });
    const address = server.address();
    if (address && typeof address === 'object') {
      port = address.port;
    }
    return getState();
  }

  async function stop() {
    if (!started && !server) {
      return;
    }
    started = false;
    if (client) {
      client.destroy();
      resetClient();
    }
    const closing = server;
    server = null;
    if (closing) {
      await new Promise((resolve) => closing.close(() => resolve()));
    }
  }

  return Object.assign(events, {
    start,
    stop,
    getState
  });
}

module.exports = {
  HEADER_SIZE,
  MAX_FRAME_BYTES,
  createDirectModeServer
};
