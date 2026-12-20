#include "device_provider.h"

#include <cstring>

#if defined(_WIN32)
#define NOVA_DRIVER_EXPORT extern "C" __declspec(dllexport)
#else
#define NOVA_DRIVER_EXPORT extern "C" __attribute__((visibility("default")))
#endif

NovaDeviceProvider deviceProvider;

NOVA_DRIVER_EXPORT void* HmdDriverFactory(const char* pInterfaceName, int* pReturnCode) {
    if (std::strcmp(vr::IServerTrackedDeviceProvider_Version, pInterfaceName) == 0) {
        return &deviceProvider;
    }
    if (pReturnCode) {
        *pReturnCode = vr::VRInitError_Init_InterfaceNotFound;
    }
    return nullptr;
}
