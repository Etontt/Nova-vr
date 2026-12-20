#pragma once

#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <thread>

#include "openvr_driver.h"
#include "pose_common.h"

class NovaDisplayComponent final : public vr::IVRDisplayComponent {
public:
    void GetWindowBounds(int32_t* pnX, int32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) override;
    bool IsDisplayOnDesktop() override;
    bool IsDisplayRealDisplay() override;
    void GetRecommendedRenderTargetSize(uint32_t* pnWidth, uint32_t* pnHeight) override;
    void GetEyeOutputViewport(vr::EVREye eEye, uint32_t* pnX, uint32_t* pnY, uint32_t* pnWidth, uint32_t* pnHeight) override;
    void GetProjectionRaw(vr::EVREye eEye, float* pfLeft, float* pfRight, float* pfTop, float* pfBottom) override;
    vr::DistortionCoordinates_t ComputeDistortion(vr::EVREye eEye, float fU, float fV) override;
    bool ComputeInverseDistortion(vr::HmdVector2_t* pResult, vr::EVREye eEye, uint32_t unChannel, float fU, float fV) override;

private:
    int32_t windowX_ = 0;
    int32_t windowY_ = 0;
    uint32_t windowWidth_ = 1280;
    uint32_t windowHeight_ = 720;
};

class NovaHmdDevice final : public vr::ITrackedDeviceServerDriver {
public:
    NovaHmdDevice();

    vr::EVRInitError Activate(uint32_t unObjectId) override;
    void EnterStandby() override;
    void* GetComponent(const char* pchComponentNameAndVersion) override;
    void DebugRequest(const char* pchRequest, char* pchResponseBuffer, uint32_t unResponseBufferSize) override;
    vr::DriverPose_t GetPose() override;
    void Deactivate() override;

    const std::string& GetSerialNumber();
    void RunFrame();
    void ProcessEvent(const vr::VREvent_t& event);

private:
    void PoseUpdateThread();
    void ReceivePoseThread();
    void ReceiveWebcamPoseThread();
    vr::HmdQuaternion_t QuaternionFromEuler(float yaw, float pitch, float roll) const;

    std::unique_ptr<NovaDisplayComponent> displayComponent_;
    std::string serialNumber_ = "nova-vr-phone";
    std::atomic<bool> active_{false};
    std::atomic<uint32_t> deviceIndex_{vr::k_unTrackedDeviceIndexInvalid};
    std::thread poseThread_;
    std::thread receiveThread_;
    std::thread webcamReceiveThread_;
    NovaPose pose_;
    uint16_t port_ = 8766;
    uint16_t webcamPort_ = 8770;
};
