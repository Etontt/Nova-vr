#pragma once

#include <atomic>
#include <cstdint>
#include <string>
#include <thread>

#include "openvr_driver.h"
#include "pose_common.h"

class NovaControllerDevice final : public vr::ITrackedDeviceServerDriver {
public:
    NovaControllerDevice(std::string serialNumber, uint16_t port, bool leftHand);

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

    std::string serialNumber_;
    uint16_t port_;
    bool leftHand_;
    std::atomic<bool> active_{false};
    std::atomic<uint32_t> deviceIndex_{vr::k_unTrackedDeviceIndexInvalid};
    std::thread poseThread_;
    std::thread receiveThread_;
    NovaPose pose_;
};
