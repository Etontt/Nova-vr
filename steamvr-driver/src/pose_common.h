#pragma once

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>

#include "openvr_driver.h"

struct NovaPose {
    std::atomic<float> yaw{0.0f};
    std::atomic<float> pitch{0.0f};
    std::atomic<float> roll{0.0f};
    std::atomic<float> quaternionW{1.0f};
    std::atomic<float> quaternionX{0.0f};
    std::atomic<float> quaternionY{0.0f};
    std::atomic<float> quaternionZ{0.0f};
    std::atomic<float> positionX{0.0f};
    std::atomic<float> positionY{0.0f};
    std::atomic<float> positionZ{0.0f};
    std::atomic<bool> quaternionValid{false};
    std::atomic<int64_t> lastQuaternionUpdateMs{0};
};

inline int64_t NovaCurrentTimeMs() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()
    ).count();
}

inline bool NovaPoseFresh(const NovaPose& pose, int64_t maximumAgeMs = 500) {
    if (!pose.quaternionValid.load()) {
        return false;
    }
    const int64_t age = NovaCurrentTimeMs() - pose.lastQuaternionUpdateMs.load();
    return age >= 0 && age <= maximumAgeMs;
}

inline vr::HmdQuaternion_t NovaQuaternionFromPose(const NovaPose& pose) {
    vr::HmdQuaternion_t quaternion{};
    quaternion.w = pose.quaternionW.load();
    quaternion.x = pose.quaternionX.load();
    quaternion.y = pose.quaternionY.load();
    quaternion.z = pose.quaternionZ.load();
    const float norm = std::sqrt(
        quaternion.w * quaternion.w
        + quaternion.x * quaternion.x
        + quaternion.y * quaternion.y
        + quaternion.z * quaternion.z
    );
    if (norm > 0.0f) {
        quaternion.w /= norm;
        quaternion.x /= norm;
        quaternion.y /= norm;
        quaternion.z /= norm;
    } else {
        quaternion.w = 1.0f;
        quaternion.x = 0.0f;
        quaternion.y = 0.0f;
        quaternion.z = 0.0f;
    }
    return quaternion;
}

inline bool NovaDecodeWebcamPose(const char* data, int size, NovaPose& pose) {
    if (size != 32 || std::memcmp(data, "NPSQ", 4) != 0) {
        return false;
    }
    float values[7]{};
    std::memcpy(values, data + 4, sizeof(values));
    const float norm = std::sqrt(
        values[0] * values[0]
        + values[1] * values[1]
        + values[2] * values[2]
        + values[3] * values[3]
    );
    if (!std::isfinite(norm) || norm < 0.0001f) {
        return false;
    }
    for (float value : values) {
        if (!std::isfinite(value)) {
            return false;
        }
    }
    pose.quaternionW.store(values[0] / norm);
    pose.quaternionX.store(values[1] / norm);
    pose.quaternionY.store(values[2] / norm);
    pose.quaternionZ.store(values[3] / norm);
    pose.positionX.store(values[4]);
    pose.positionY.store(values[5]);
    pose.positionZ.store(values[6]);
    pose.lastQuaternionUpdateMs.store(NovaCurrentTimeMs());
    pose.quaternionValid.store(true);
    return true;
}
