#include "device_provider.h"

vr::EVRInitError NovaDeviceProvider::Init(vr::IVRDriverContext* pDriverContext) {
    VR_INIT_SERVER_DRIVER_CONTEXT(pDriverContext);
    hmdDevice_ = std::make_unique<NovaHmdDevice>();
    if (!vr::VRServerDriverHost()->TrackedDeviceAdded(
            hmdDevice_->GetSerialNumber().c_str(),
            vr::TrackedDeviceClass_HMD,
            hmdDevice_.get())) {
        return vr::VRInitError_Driver_Unknown;
    }
    return vr::VRInitError_None;
}

const char* const* NovaDeviceProvider::GetInterfaceVersions() {
    return vr::k_InterfaceVersions;
}

void NovaDeviceProvider::RunFrame() {
    if (hmdDevice_) {
        hmdDevice_->RunFrame();
    }
    vr::VREvent_t event{};
    while (vr::VRServerDriverHost()->PollNextEvent(&event, sizeof(vr::VREvent_t))) {
        if (hmdDevice_) {
            hmdDevice_->ProcessEvent(event);
        }
    }
}

bool NovaDeviceProvider::ShouldBlockStandbyMode() {
    return false;
}

void NovaDeviceProvider::EnterStandby() {
}

void NovaDeviceProvider::LeaveStandby() {
}

void NovaDeviceProvider::Cleanup() {
    hmdDevice_.reset();
}
