(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaTracking = factory();
  }
})(typeof self !== 'undefined' ? self : globalThis, function () {
  const identity = () => ({ w: 1, x: 0, y: 0, z: 0 });

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function finite(value) {
    return Number.isFinite(value);
  }

  function subtract(left, right) {
    return { x: left.x - right.x, y: left.y - right.y, z: left.z - right.z };
  }

  function cross(left, right) {
    return {
      x: left.y * right.z - left.z * right.y,
      y: left.z * right.x - left.x * right.z,
      z: left.x * right.y - left.y * right.x
    };
  }

  function normalize(vector) {
    const length = Math.sqrt(vector.x * vector.x + vector.y * vector.y + vector.z * vector.z);
    if (!finite(length) || length < 0.00001) {
      return null;
    }
    return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
  }

  function midpoint(left, right) {
    return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, z: ((left.z || 0) + (right.z || 0)) / 2 };
  }

  function distance(left, right) {
    const delta = subtract(left, right);
    return Math.sqrt(delta.x * delta.x + delta.y * delta.y + delta.z * delta.z);
  }

  function normalizeQuaternion(quaternion) {
    const length = Math.sqrt(
      quaternion.w * quaternion.w
      + quaternion.x * quaternion.x
      + quaternion.y * quaternion.y
      + quaternion.z * quaternion.z
    );
    if (!finite(length) || length < 0.00001) {
      return identity();
    }
    return {
      w: quaternion.w / length,
      x: quaternion.x / length,
      y: quaternion.y / length,
      z: quaternion.z / length
    };
  }

  function quaternionFromMatrix(matrix) {
    if (!Array.isArray(matrix) || matrix.length < 16 || !matrix.slice(0, 16).every(finite)) {
      return null;
    }
    const m00 = matrix[0];
    const m01 = matrix[1];
    const m02 = matrix[2];
    const m10 = matrix[4];
    const m11 = matrix[5];
    const m12 = matrix[6];
    const m20 = matrix[8];
    const m21 = matrix[9];
    const m22 = matrix[10];
    const trace = m00 + m11 + m22;
    let quaternion;
    if (trace > 0) {
      const scale = Math.sqrt(trace + 1) * 2;
      quaternion = {
        w: 0.25 * scale,
        x: (m21 - m12) / scale,
        y: (m02 - m20) / scale,
        z: (m10 - m01) / scale
      };
    } else if (m00 > m11 && m00 > m22) {
      const scale = Math.sqrt(1 + m00 - m11 - m22) * 2;
      quaternion = {
        w: (m21 - m12) / scale,
        x: 0.25 * scale,
        y: (m01 + m10) / scale,
        z: (m02 + m20) / scale
      };
    } else if (m11 > m22) {
      const scale = Math.sqrt(1 + m11 - m00 - m22) * 2;
      quaternion = {
        w: (m02 - m20) / scale,
        x: (m01 + m10) / scale,
        y: 0.25 * scale,
        z: (m12 + m21) / scale
      };
    } else {
      const scale = Math.sqrt(1 + m22 - m00 - m11) * 2;
      quaternion = {
        w: (m10 - m01) / scale,
        x: (m02 + m20) / scale,
        y: (m12 + m21) / scale,
        z: 0.25 * scale
      };
    }
    return normalizeQuaternion(quaternion);
  }

  function quaternionFromBasis(xAxis, yAxis, zAxis) {
    const x = normalize(xAxis);
    const y = normalize(yAxis);
    const z = normalize(zAxis || cross(x || { x: 1, y: 0, z: 0 }, y || { x: 0, y: 1, z: 0 }));
    if (!x || !y || !z) {
      return null;
    }
    const orthogonalX = normalize(cross(y, z));
    const orthogonalY = normalize(cross(z, x));
    if (!orthogonalX || !orthogonalY) {
      return null;
    }
    return quaternionFromMatrix([
      orthogonalX.x, orthogonalY.x, z.x, 0,
      orthogonalX.y, orthogonalY.y, z.y, 0,
      orthogonalX.z, orthogonalY.z, z.z, 0,
      0, 0, 0, 1
    ]);
  }

  function toWorld(point) {
    return { x: point.x, y: -point.y, z: point.z || 0 };
  }

  function faceToPose(result) {
    const landmarks = result?.faceLandmarks?.[0];
    const matrix = result?.facialTransformationMatrixes?.[0];
    let quaternion = quaternionFromMatrix(matrix);
    let position = null;
    if (matrix && [12, 13, 14].every((index) => finite(matrix[index]))
      && [12, 13, 14].some((index) => Math.abs(matrix[index]) > 0.000001)) {
      position = {
        x: clamp(matrix[12] * 2, -2, 2),
        y: clamp(-matrix[13] * 2, -2, 2),
        z: clamp(matrix[14] * 2, -2, 2)
      };
    }

    if ((!quaternion || !position) && landmarks && landmarks.length > 263) {
      const leftEye = landmarks[33];
      const rightEye = landmarks[263];
      const forehead = landmarks[10];
      const chin = landmarks[152];
      if (leftEye && rightEye && forehead && chin) {
        const worldLeft = toWorld(leftEye);
        const worldRight = toWorld(rightEye);
        const xAxis = normalize(subtract(worldRight, worldLeft));
        const yAxis = normalize(subtract(toWorld(forehead), toWorld(chin)));
        quaternion = quaternionFromBasis(xAxis, yAxis, cross(xAxis || { x: 1, y: 0, z: 0 }, yAxis || { x: 0, y: 1, z: 0 })) || quaternion;
        if (!position) {
          const center = midpoint(leftEye, rightEye);
          const width = Math.max(distance(leftEye, rightEye), 0.05);
          position = {
            x: clamp((center.x - 0.5) * 2, -2, 2),
            y: clamp((0.5 - center.y) * 2, -2, 2),
            z: clamp((0.25 / width - 1) * 0.5, -1, 1)
          };
        }
      }
    }

    if (!quaternion && !position) {
      return null;
    }
    return {
      quaternion: quaternion || identity(),
      position: position || { x: 0, y: 0, z: 0 }
    };
  }

  function handToPose(landmarks, worldLandmarks) {
    if (!Array.isArray(landmarks) || landmarks.length < 18) {
      return null;
    }
    const wrist = landmarks[0];
    const index = landmarks[5];
    const middle = landmarks[9];
    const pinky = landmarks[17];
    if (!wrist || !index || !middle || !pinky) {
      return null;
    }
    const worldWrist = toWorld(wrist);
    const xAxis = normalize(subtract(toWorld(pinky), toWorld(index)));
    const yAxis = normalize(subtract(toWorld(middle), worldWrist));
    const quaternion = quaternionFromBasis(xAxis, yAxis, cross(xAxis || { x: 1, y: 0, z: 0 }, yAxis || { x: 0, y: 1, z: 0 })) || identity();
    let position;
    const world = worldLandmarks?.[0];
    if (world && finite(world.x) && finite(world.y) && finite(world.z)) {
      position = {
        x: clamp(world.x, -2, 2),
        y: clamp(world.y, -2, 2),
        z: clamp(world.z, -2, 2)
      };
    } else {
      position = {
        x: clamp((wrist.x - 0.5) * 2, -2, 2),
        y: clamp((0.5 - wrist.y) * 2, -2, 2),
        z: clamp((wrist.z || 0) * 2, -1, 1)
      };
    }
    return { quaternion, position };
  }

  return {
    clamp,
    faceToPose,
    handToPose,
    normalizeQuaternion,
    quaternionFromBasis,
    quaternionFromMatrix
  };
});
