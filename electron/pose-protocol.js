const WEBCAM_POSE_MAGIC = 'NPSQ';
const WEBCAM_POSE_SIZE = 32;
const WEBCAM_PORTS = {
  left: 8768,
  right: 8769,
  hmd: 8770
};

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function encodeWebcamPose(pose) {
  if (!pose?.quaternion || !pose?.position) {
    throw new Error('A webcam pose needs rotation and position');
  }
  const values = [
    pose.quaternion.w,
    pose.quaternion.x,
    pose.quaternion.y,
    pose.quaternion.z,
    pose.position.x,
    pose.position.y,
    pose.position.z
  ];
  if (!values.every(finite)) {
    throw new Error('Webcam pose values must be finite numbers');
  }
  const norm = Math.sqrt(values.slice(0, 4).reduce((sum, value) => sum + value * value, 0));
  if (norm < 0.0001) {
    throw new Error('Webcam pose rotation must be nonzero');
  }
  const packet = Buffer.alloc(WEBCAM_POSE_SIZE);
  packet.write(WEBCAM_POSE_MAGIC, 0, 'ascii');
  values.forEach((value, index) => packet.writeFloatLE(value, 4 + index * 4));
  return packet;
}

function decodeWebcamPose(packet) {
  if (!Buffer.isBuffer(packet) || packet.length !== WEBCAM_POSE_SIZE || packet.toString('ascii', 0, 4) !== WEBCAM_POSE_MAGIC) {
    return null;
  }
  const values = Array.from({ length: 7 }, (_, index) => packet.readFloatLE(4 + index * 4));
  if (!values.every(finite)) {
    return null;
  }
  const norm = Math.sqrt(values.slice(0, 4).reduce((sum, value) => sum + value * value, 0));
  if (norm < 0.0001) {
    return null;
  }
  return {
    quaternion: { w: values[0], x: values[1], y: values[2], z: values[3] },
    position: { x: values[4], y: values[5], z: values[6] }
  };
}

module.exports = {
  WEBCAM_POSE_MAGIC,
  WEBCAM_POSE_SIZE,
  WEBCAM_PORTS,
  decodeWebcamPose,
  encodeWebcamPose
};
