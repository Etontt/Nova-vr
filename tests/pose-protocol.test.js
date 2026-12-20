const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WEBCAM_POSE_SIZE,
  decodeWebcamPose,
  encodeWebcamPose
} = require('../electron/pose-protocol');

test('webcam pose packets round-trip quaternion and position', () => {
  const pose = {
    quaternion: { w: 0.5, x: 0.5, y: 0.5, z: 0.5 },
    position: { x: 1.25, y: -0.5, z: 2 }
  };
  const packet = encodeWebcamPose(pose);
  assert.equal(packet.length, WEBCAM_POSE_SIZE);
  assert.equal(packet.toString('ascii', 0, 4), 'NPSQ');
  assert.deepEqual(decodeWebcamPose(packet), pose);
});

test('webcam pose decoder rejects malformed packets', () => {
  assert.equal(decodeWebcamPose(Buffer.alloc(12)), null);
  const packet = encodeWebcamPose({
    quaternion: { w: 1, x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 }
  });
  packet.write('NOPE', 0, 'ascii');
  assert.equal(decodeWebcamPose(packet), null);
  assert.throws(() => encodeWebcamPose({ quaternion: { w: 0, x: 0, y: 0, z: 0 }, position: { x: 0, y: 0, z: 0 } }), /nonzero/);
});
