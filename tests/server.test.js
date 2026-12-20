const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocket } = require('ws');
const { createNovaServer, validOrientation } = require('../electron/server');

async function startServer(t, options = {}) {
  const server = createNovaServer({
    host: '127.0.0.1',
    port: 0,
    pairingCode: '123456',
    ...options
  });
  await server.start();
  t.after(() => server.stop());
  return server;
}

async function connect(port) {
  const webSocket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await once(webSocket, 'open');
  return webSocket;
}

function nextMessage(webSocket) {
  return new Promise((resolve, reject) => {
    const onMessage = (data) => {
      cleanup();
      resolve(data.toString());
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Socket closed before a message arrived'));
    };
    const cleanup = () => {
      webSocket.off('message', onMessage);
      webSocket.off('error', onError);
      webSocket.off('close', onClose);
    };
    webSocket.on('message', onMessage);
    webSocket.once('error', onError);
    webSocket.once('close', onClose);
  });
}

function nextBinaryMessage(webSocket) {
  return new Promise((resolve, reject) => {
    const onMessage = (data, isBinary) => {
      if (!isBinary) {
        return;
      }
      cleanup();
      resolve(data);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      webSocket.off('message', onMessage);
      webSocket.off('error', onError);
    };
    webSocket.on('message', onMessage);
    webSocket.once('error', onError);
  });
}

test('health endpoint reports the local server without exposing pairing details', { timeout: 5000 }, async (t) => {
  const server = await startServer(t);
  const response = await fetch(`http://127.0.0.1:${server.getState().port}/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.app, 'Nova VR');
  assert.equal(body.protocol, 1);
  assert.equal(body.status, 'running');
  assert.equal(body.clients, 0);
  assert.equal('pairingCode' in body, false);
});

test('paired clients receive orientation updates and binary frames', { timeout: 5000 }, async (t) => {
  const frame = Buffer.from([255, 216, 255, 224, 1, 2, 3, 255, 217]);
  const server = await startServer(t, { frameProvider: async () => frame });
  const webSocket = await connect(server.getState().port);

  const pairedMessage = nextMessage(webSocket);
  webSocket.send(JSON.stringify({ type: 'pair', code: '123456', deviceName: 'Test Phone' }));
  assert.deepEqual(JSON.parse(await pairedMessage), { type: 'paired', protocol: 1 });
  assert.equal(server.getState().clients[0].deviceName, 'Test Phone');

  const orientationPromise = once(server, 'orientation');
  webSocket.send(JSON.stringify({ type: 'orientation', yaw: 45, pitch: -20, roll: 10 }));
  const [orientation] = await orientationPromise;
  assert.deepEqual(orientation, { yaw: 45, pitch: -20, roll: 10 });

  const binaryPromise = nextBinaryMessage(webSocket);
  const receivedFrame = await binaryPromise;
  assert.deepEqual(receivedFrame, frame);
  webSocket.close();
});

test('paired clients can send hand landmarks and PCM audio', { timeout: 5000 }, async (t) => {
  const server = await startServer(t);
  const webSocket = await connect(server.getState().port);
  const pairedMessage = nextMessage(webSocket);
  webSocket.send(JSON.stringify({ type: 'pair', code: '123456', deviceName: 'Test Phone' }));
  await pairedMessage;

  const landmarks = Array.from({ length: 21 }, (_, index) => ({
    x: index / 21,
    y: 0.5,
    z: 0
  }));
  const handPromise = once(server, 'hand');
  webSocket.send(JSON.stringify({ type: 'hand', hands: [{ landmarks }] }));
  const [hand] = await handPromise;
  assert.equal(hand.deviceName, 'Test Phone');
  assert.equal(hand.hands[0].landmarks.length, 21);

  const pcm = Buffer.from([1, 0, 2, 0, 3, 0]);
  const audioPromise = once(server, 'audio');
  webSocket.send(pcm, { binary: true });
  const [audio] = await audioPromise;
  assert.equal(audio.deviceName, 'Test Phone');
  assert.deepEqual(audio.data, pcm);
  webSocket.close();
});

test('invalid pairing codes are rejected', { timeout: 5000 }, async (t) => {
  const server = await startServer(t);
  const webSocket = await connect(server.getState().port);
  const closed = once(webSocket, 'close');
  const message = nextMessage(webSocket);
  webSocket.send(JSON.stringify({ type: 'pair', code: '000000' }));
  assert.deepEqual(JSON.parse(await message), { type: 'error', message: 'Invalid pairing code' });
  await closed;
  assert.equal(server.getState().clients.length, 0);
});

test('orientation validation rejects malformed values', () => {
  assert.equal(validOrientation({ yaw: 10, pitch: 20, roll: 30 }), true);
  assert.equal(validOrientation({ yaw: 200, pitch: 20, roll: 30 }), false);
  assert.equal(validOrientation({ yaw: 10, pitch: 100, roll: 30 }), false);
  assert.equal(validOrientation({ yaw: '10', pitch: 20, roll: 30 }), false);
});

test('direct-mode frames broadcast a side-by-side layout before video', { timeout: 5000 }, async (t) => {
  const server = await startServer(t);
  const webSocket = await connect(server.getState().port);
  const pairedMessage = nextMessage(webSocket);
  webSocket.send(JSON.stringify({ type: 'pair', code: '123456', deviceName: 'Test Phone' }));
  await pairedMessage;

  const frame = Buffer.from([255, 216, 255, 217]);
  const layoutPromise = nextMessage(webSocket);
  const binaryPromise = nextBinaryMessage(webSocket);
  assert.equal(server.sendFrame(frame, { sideBySide: true }), true);
  assert.deepEqual(JSON.parse(await layoutPromise), { type: 'video-layout', sideBySide: true });
  assert.deepEqual(await binaryPromise, frame);
  webSocket.close();
});
