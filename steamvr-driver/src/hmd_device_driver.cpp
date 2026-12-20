#include <winsock2.h>
#include <ws2tcpip.h>

#include "hmd_device_driver.h"

#include <chrono>
#include <cmath>
#include <cstring>

NovaHmdDevice::NovaHmdDevice()
    : displayComponent_(std::make_unique<NovaDisplayComponent>()) {
}

vr::EVRInitError NovaHmdDevice::Activate(uint32_t unObjectId) {
    deviceIndex_ = unObjectId;
    active_ = true;
    vr::PropertyContainerHandle_t container = vr::VRProperties()->TrackedDeviceToPropertyContainer(deviceIndex_);
    vr::VRProperties()->SetStringProperty(container, vr::Prop_ModelNumber_String, "Nova VR OpenVR HMD");
    vr::VRProperties()->SetStringProperty(container, vr::Prop_SerialNumber_String, serialNumber_.c_str());
    const float ipd = vr::VRSettings()->GetFloat(vr::k_pch_SteamVR_Section, vr::k_pch_SteamVR_IPD_Float);
    vr::VRProperties()->SetFloatProperty(container, vr::Prop_UserIpdMeters_Float, ipd);
    vr::VRProperties()->SetFloatProperty(container, vr::Prop_DisplayFrequency_Float, 90.0f);
    vr::VRProperties()->SetFloatProperty(container, vr::Prop_SecondsFromVsyncToPhotons_Float, 0.11f);
    vr::VRProperties()->SetBoolProperty(container, vr::Prop_IsOnDesktop_Bool, true);
    vr::VRProperties()->SetBoolProperty(container, vr::Prop_DisplayDebugMode_Bool, true);
    poseThread_ = std::thread(&NovaHmdDevice::PoseUpdateThread, this);
    receiveThread_ = std::thread(&NovaHmdDevice::ReceivePoseThread, this);
    webcamReceiveThread_ = std::thread(&NovaHmdDevice::ReceiveWebcamPoseThread, this);
    return vr::VRInitError_None;
}

void NovaHmdDevice::EnterStandby() {
}

void* NovaHmdDevice::GetComponent(const char* pchComponentNameAndVersion) {
    if (std::strcmp(pchComponentNameAndVersion, vr::IVRDisplayComponent_Version) == 0) {
        return displayComponent_.get();
    }
    return nullptr;
}

void NovaHmdDevice::DebugRequest(const char* pchRequest, char* pchResponseBuffer, uint32_t unResponseBufferSize) {
    if (unResponseBufferSize > 0) {
        pchResponseBuffer[0] = 0;
    }
}

vr::DriverPose_t NovaHmdDevice::GetPose() {
    vr::DriverPose_t pose{};
    pose.qWorldFromDriverRotation.w = 1.0f;
    pose.qDriverFromHeadRotation.w = 1.0f;
    const bool webcamFresh = NovaPoseFresh(pose_);
    if (webcamFresh) {
        pose.qRotation = NovaQuaternionFromPose(pose_);
        pose.vecPosition[0] = pose_.positionX.load();
        pose.vecPosition[1] = 1.6f + pose_.positionY.load();
        pose.vecPosition[2] = pose_.positionZ.load();
    } else {
        pose.qRotation = QuaternionFromEuler(pose_.yaw.load(), pose_.pitch.load(), pose_.roll.load());
        pose.vecPosition[0] = 0.0f;
        pose.vecPosition[1] = 1.6f;
        pose.vecPosition[2] = 0.0f;
    }
    pose.poseIsValid = true;
    pose.deviceIsConnected = true;
    pose.result = vr::TrackingResult_Running_OK;
    pose.shouldApplyHeadModel = true;
    return pose;
}

void NovaHmdDevice::Deactivate() {
    if (active_.exchange(false)) {
        if (poseThread_.joinable()) {
            poseThread_.join();
        }
        if (receiveThread_.joinable()) {
            receiveThread_.join();
        }
        if (webcamReceiveThread_.joinable()) {
            webcamReceiveThread_.join();
        }
    }
    deviceIndex_ = vr::k_unTrackedDeviceIndexInvalid;
}

const std::string& NovaHmdDevice::GetSerialNumber() {
    return serialNumber_;
}

void NovaHmdDevice::RunFrame() {
}

void NovaHmdDevice::ProcessEvent(const vr::VREvent_t& event) {
}

void NovaHmdDevice::PoseUpdateThread() {
    while (active_) {
        vr::VRServerDriverHost()->TrackedDevicePoseUpdated(
            deviceIndex_.load(),
            GetPose(),
            sizeof(vr::DriverPose_t)
        );
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    }
}

void NovaHmdDevice::ReceivePoseThread() {
    WSADATA data{};
    if (WSAStartup(MAKEWORD(2, 2), &data) != 0) {
        return;
    }
    SOCKET socketHandle = ::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (socketHandle == INVALID_SOCKET) {
        WSACleanup();
        return;
    }
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(port_);
    if (bind(socketHandle, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR) {
        closesocket(socketHandle);
        WSACleanup();
        return;
    }
    u_long nonBlocking = 1;
    ioctlsocket(socketHandle, FIONBIO, &nonBlocking);
    while (active_) {
        float values[3]{};
        sockaddr_in sender{};
        int senderSize = sizeof(sender);
        const int received = recvfrom(
            socketHandle,
            reinterpret_cast<char*>(values),
            sizeof(values),
            0,
            reinterpret_cast<sockaddr*>(&sender),
            &senderSize
        );
        if (received == static_cast<int>(sizeof(values))) {
            pose_.yaw.store(values[0]);
            pose_.pitch.store(values[1]);
            pose_.roll.store(values[2]);
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
    }
    closesocket(socketHandle);
    WSACleanup();
}

void NovaHmdDevice::ReceiveWebcamPoseThread() {
    WSADATA data{};
    if (WSAStartup(MAKEWORD(2, 2), &data) != 0) {
        return;
    }
    SOCKET socketHandle = ::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (socketHandle == INVALID_SOCKET) {
        WSACleanup();
        return;
    }
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(webcamPort_);
    if (bind(socketHandle, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR) {
        closesocket(socketHandle);
        WSACleanup();
        return;
    }
    u_long nonBlocking = 1;
    ioctlsocket(socketHandle, FIONBIO, &nonBlocking);
    while (active_) {
        char packet[32]{};
        sockaddr_in sender{};
        int senderSize = sizeof(sender);
        const int received = recvfrom(
            socketHandle,
            packet,
            sizeof(packet),
            0,
            reinterpret_cast<sockaddr*>(&sender),
            &senderSize
        );
        if (received == static_cast<int>(sizeof(packet))) {
            NovaDecodeWebcamPose(packet, received, pose_);
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
    }
    closesocket(socketHandle);
    WSACleanup();
}

vr::HmdQuaternion_t NovaHmdDevice::QuaternionFromEuler(float yaw, float pitch, float roll) const {
    const float halfYaw = yaw * 0.5f;
    const float halfPitch = pitch * 0.5f;
    const float halfRoll = roll * 0.5f;
    const float cy = std::cos(halfYaw);
    const float sy = std::sin(halfYaw);
    const float cp = std::cos(halfPitch);
    const float sp = std::sin(halfPitch);
    const float cr = std::cos(halfRoll);
    const float sr = std::sin(halfRoll);
    vr::HmdQuaternion_t quaternion{};
    quaternion.w = cy * cp * cr + sy * sp * sr;
    quaternion.x = cy * cp * sr - sy * sp * cr;
    quaternion.y = cy * sp * cr + sy * cp * sr;
    quaternion.z = sy * cp * cr - cy * sp * sr;
    const float norm = std::sqrt(
        quaternion.w * quaternion.w +
        quaternion.x * quaternion.x +
        quaternion.y * quaternion.y +
        quaternion.z * quaternion.z
    );
    if (norm > 0.0f) {
        quaternion.w /= norm;
        quaternion.x /= norm;
        quaternion.y /= norm;
        quaternion.z /= norm;
    }
    return quaternion;
}

void NovaDisplayComponent::GetWindowBounds(int32_t* pnX, int32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) {
    *pnX = windowX_;
    *pnY = windowY_;
    *pnWidth = windowWidth_;
    *pnHeight = windowHeight_;
}

bool NovaDisplayComponent::IsDisplayOnDesktop() {
    return true;
}

bool NovaDisplayComponent::IsDisplayRealDisplay() {
    return false;
}

void NovaDisplayComponent::GetRecommendedRenderTargetSize(uint32_t* pnWidth, uint32_t* pnHeight) {
    *pnWidth = windowWidth_;
    *pnHeight = windowHeight_;
}

void NovaDisplayComponent::GetEyeOutputViewport(vr::EVREye eEye, uint32_t* pnX, uint32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) {
    *pnY = 0;
    *pnWidth = windowWidth_ / 2;
    *pnHeight = windowHeight_;
    *pnX = eEye == vr::Eye_Left ? 0 : windowWidth_ / 2;
}

void NovaDisplayComponent::GetProjectionRaw(vr::EVREye eEye, float* pfLeft, float* pfRight, float* pfTop, float* pfBottom) {
    *pfLeft = -1.0f;
    *pfRight = 1.0f;
    *pfTop = -1.0f;
    *pfBottom = 1.0f;
}

vr::DistortionCoordinates_t NovaDisplayComponent::ComputeDistortion(vr::EVREye eEye, float fU, float fV) {
    vr::DistortionCoordinates_t coordinates{};
    coordinates.rfRed[0] = fU;
    coordinates.rfRed[1] = fV;
    coordinates.rfGreen[0] = fU;
    coordinates.rfGreen[1] = fV;
    coordinates.rfBlue[0] = fU;
    coordinates.rfBlue[1] = fV;
    return coordinates;
}

bool NovaDisplayComponent::ComputeInverseDistortion(vr::HmdVector2_t* pResult, vr::EVREye eEye, uint32_t unChannel, float fU, float fV) {
    return false;
}
