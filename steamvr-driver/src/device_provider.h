#pragma once

#include <memory>

#include "hmd_device_driver.h"
#include "controller_device_driver.h"
#include "openvr_driver.h"

class NovaDeviceProvider final : public vr::IServerTrackedDeviceProvider {
public:
    vr::EVRInitError Init(vr::IVRDriverContext* pDriverContext) override;
    const char* const* GetInterfaceVersions() override;
    void RunFrame() override;
    bool ShouldBlockStandbyMode() override;
    void EnterStandby() override;
    void LeaveStandby() override;
    void Cleanup() override;

private:
    std::unique_ptr<NovaHmdDevice> hmdDevice_;
    std::unique_ptr<NovaControllerDevice> leftController_;
    std::unique_ptr<NovaControllerDevice> rightController_;
};
