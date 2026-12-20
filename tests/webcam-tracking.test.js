const test = require('node:test');
const assert = require('node:assert/strict');
const {
  faceToPose,
  handToPose,
  quaternionFromBasis,
  quaternionFromMatrix
} = require('../src/webcam/tracking');

function close(actual, expected, tolerance = 0.0001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

function identityMatrix() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

test('matrix and basis conversion preserve identity rotation', () => {
  const matrixQuaternion = quaternionFromMatrix(identityMatrix());
  close(matrixQuaternion.w, 1);
  close(matrixQuaternion.x, 0);
  close(matrixQuaternion.y, 0);
  close(matrixQuaternion.z, 0);
  const basisQuaternion = quaternionFromBasis(
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 }
  );
  close(basisQuaternion.w, 1);
  close(basisQuaternion.z, 0);
});

test('matrix conversion produces a normalized quarter-turn quaternion', () => {
  const quaternion = quaternionFromMatrix([0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  close(quaternion.w, Math.SQRT1_2);
  close(quaternion.z, Math.SQRT1_2);
  close(quaternion.w * quaternion.w + quaternion.x * quaternion.x + quaternion.y * quaternion.y + quaternion.z * quaternion.z, 1);
});

test('face landmarks provide an experimental position fallback', () => {
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[33] = { x: 0.4, y: 0.5, z: 0 };
  landmarks[263] = { x: 0.6, y: 0.5, z: 0 };
  landmarks[10] = { x: 0.5, y: 0.3, z: 0 };
  landmarks[152] = { x: 0.5, y: 0.7, z: 0 };
  const pose = faceToPose({ faceLandmarks: [landmarks], facialTransformationMatrixes: [] });
  close(pose.quaternion.w, 1);
  close(pose.position.x, 0);
  close(pose.position.y, 0);
  close(pose.position.z, 0.125);
});

test('face transformation translation is converted and clamped', () => {
  const matrix = identityMatrix();
  matrix[12] = 0.1;
  matrix[13] = 0.2;
  matrix[14] = -0.1;
  const pose = faceToPose({ faceLandmarks: [], facialTransformationMatrixes: [matrix] });
  close(pose.position.x, 0.2);
  close(pose.position.y, -0.4);
  close(pose.position.z, -0.2);
});

test('hand landmarks use world position and palm orientation', () => {
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[0] = { x: 0.5, y: 0.8, z: 0 };
  landmarks[5] = { x: 0.45, y: 0.5, z: 0 };
  landmarks[9] = { x: 0.5, y: 0.4, z: 0 };
  landmarks[17] = { x: 0.55, y: 0.5, z: 0 };
  const pose = handToPose(landmarks, [{ x: 0.1, y: 0.2, z: -0.3 }]);
  close(pose.quaternion.w, 1);
  close(pose.position.x, 0.1);
  close(pose.position.y, 0.2);
  close(pose.position.z, -0.3);
  assert.equal(handToPose([]), null);
});
