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
    leftController_ = std::make_unique<NovaControllerDevice>("nova-vr-left-hand", 8768, true);
    if (!vr::VRServerDriverHost()->TrackedDeviceAdded(
            leftController_->GetSerialNumber().c_str(),
            vr::TrackedDeviceClass_Controller,
            leftController_.get())) {
        return vr::VRInitError_Driver_Unknown;
    }
    rightController_ = std::make_unique<NovaControllerDevice>("nova-vr-right-hand", 8769, false);
    if (!vr::VRServerDriverHost()->TrackedDeviceAdded(
            rightController_->GetSerialNumber().c_str(),
            vr::TrackedDeviceClass_Controller,
            rightController_.get())) {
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
    if (leftController_) {
        leftController_->RunFrame();
    }
    if (rightController_) {
        rightController_->RunFrame();
    }
    vr::VREvent_t event{};
    while (vr::VRServerDriverHost()->PollNextEvent(&event, sizeof(vr::VREvent_t))) {
        if (hmdDevice_) {
            hmdDevice_->ProcessEvent(event);
        }
        if (leftController_) {
            leftController_->ProcessEvent(event);
        }
        if (rightController_) {
            rightController_->ProcessEvent(event);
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
    rightController_.reset();
    leftController_.reset();
    hmdDevice_.reset();
}
