const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { createDirectModeServer, HEADER_SIZE } = require('../electron/direct-mode-server');

function makeFrame(width, height, value) {
  const header = Buffer.alloc(HEADER_SIZE);
  header.write('NOVA', 0, 'ascii');
  header.writeUInt32LE(width, 4);
  header.writeUInt32LE(height, 8);
  const pixels = Buffer.alloc(width * height * 4, value);
  return Buffer.concat([header, pixels]);
}

test('direct-mode server reassembles fragmented RGBA frames', { timeout: 5000 }, async (t) => {
  const server = createDirectModeServer({ host: '127.0.0.1', port: 0 });
  await server.start();
  t.after(() => server.stop());
  const socket = net.connect(server.getState().port, '127.0.0.1');
  await once(socket, 'connect');
  t.after(() => socket.destroy());
  const framePromise = once(server, 'frame');
  const frame = makeFrame(2, 1, 127);
  socket.write(frame.subarray(0, 5));
  socket.write(frame.subarray(5, HEADER_SIZE + 3));
  socket.write(frame.subarray(HEADER_SIZE + 3));
  const [received] = await framePromise;
  assert.equal(received.width, 2);
  assert.equal(received.height, 1);
  assert.deepEqual(received.data, frame.subarray(HEADER_SIZE));
});

test('direct-mode server rejects invalid frame headers', { timeout: 5000 }, async (t) => {
  const server = createDirectModeServer({ host: '127.0.0.1', port: 0 });
  await server.start();
  t.after(() => server.stop());
  const socket = net.connect(server.getState().port, '127.0.0.1');
  await once(socket, 'connect');
  t.after(() => socket.destroy());
  const errorPromise = once(server, 'server-error');
  socket.write('NOPE\0\0\0\0\0\0\0\0');
  const [error] = await errorPromise;
  assert.match(error.message, /header/);
});
