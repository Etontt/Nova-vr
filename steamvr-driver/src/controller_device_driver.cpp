#include <winsock2.h>
#include <ws2tcpip.h>

#include "controller_device_driver.h"

#include <chrono>
#include <cstring>
#include <utility>

NovaControllerDevice::NovaControllerDevice(std::string serialNumber, uint16_t port, bool leftHand)
    : serialNumber_(std::move(serialNumber)), port_(port), leftHand_(leftHand) {
}

vr::EVRInitError NovaControllerDevice::Activate(uint32_t unObjectId) {
    deviceIndex_ = unObjectId;
    active_ = true;
    vr::PropertyContainerHandle_t container = vr::VRProperties()->TrackedDeviceToPropertyContainer(deviceIndex_);
    vr::VRProperties()->SetStringProperty(container, vr::Prop_ModelNumber_String, "Nova VR Webcam Controller");
    vr::VRProperties()->SetStringProperty(container, vr::Prop_SerialNumber_String, serialNumber_.c_str());
    vr::VRProperties()->SetInt32Property(
        container,
        vr::Prop_ControllerRoleHint_Int32,
        leftHand_ ? vr::TrackedControllerRole_LeftHand : vr::TrackedControllerRole_RightHand
    );
    vr::VRProperties()->SetBoolProperty(container, vr::Prop_IsOnDesktop_Bool, false);
    poseThread_ = std::thread(&NovaControllerDevice::PoseUpdateThread, this);
    receiveThread_ = std::thread(&NovaControllerDevice::ReceivePoseThread, this);
    return vr::VRInitError_None;
}

void NovaControllerDevice::EnterStandby() {
}

void* NovaControllerDevice::GetComponent(const char* pchComponentNameAndVersion) {
    return nullptr;
}

void NovaControllerDevice::DebugRequest(const char* pchRequest, char* pchResponseBuffer, uint32_t unResponseBufferSize) {
    if (unResponseBufferSize > 0) {
        pchResponseBuffer[0] = 0;
    }
}

vr::DriverPose_t NovaControllerDevice::GetPose() {
    vr::DriverPose_t pose{};
    pose.qWorldFromDriverRotation.w = 1.0f;
    pose.qDriverFromHeadRotation.w = 1.0f;
    const bool fresh = NovaPoseFresh(pose_, 1000);
    pose.qRotation = NovaQuaternionFromPose(pose_);
    pose.vecPosition[0] = fresh ? pose_.positionX.load() : (leftHand_ ? -0.2f : 0.2f);
    pose.vecPosition[1] = fresh ? pose_.positionY.load() : 1.2f;
    pose.vecPosition[2] = fresh ? pose_.positionZ.load() : 0.0f;
    pose.poseIsValid = fresh;
    pose.deviceIsConnected = fresh;
    pose.result = fresh ? vr::TrackingResult_Running_OK : vr::TrackingResult_Uninitialized;
    pose.shouldApplyHeadModel = false;
    return pose;
}

void NovaControllerDevice::Deactivate() {
    if (active_.exchange(false)) {
        if (poseThread_.joinable()) {
            poseThread_.join();
        }
        if (receiveThread_.joinable()) {
            receiveThread_.join();
        }
    }
    deviceIndex_ = vr::k_unTrackedDeviceIndexInvalid;
}

const std::string& NovaControllerDevice::GetSerialNumber() {
    return serialNumber_;
}

void NovaControllerDevice::RunFrame() {
}

void NovaControllerDevice::ProcessEvent(const vr::VREvent_t& event) {
}

void NovaControllerDevice::PoseUpdateThread() {
    while (active_) {
        vr::VRServerDriverHost()->TrackedDevicePoseUpdated(
            deviceIndex_.load(),
            GetPose(),
            sizeof(vr::DriverPose_t)
        );
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    }
}

void NovaControllerDevice::ReceivePoseThread() {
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
