#pragma once

#include <winsock2.h>
#include <d3d11.h>
#include <dxgi.h>
#include <wrl/client.h>

#include <cstdint>
#include <map>
#include <mutex>
#include <vector>

#include "openvr_driver.h"

class NovaDirectModeComponent final : public vr::IVRDriverDirectModeComponent {
public:
    NovaDirectModeComponent();
    ~NovaDirectModeComponent();

    void CreateSwapTextureSet(uint32_t unPid, const SwapTextureSetDesc_t* pSwapTextureSetDesc, SwapTextureSet_t* pOutSwapTextureSet) override;
    void DestroySwapTextureSet(vr::SharedTextureHandle_t sharedTextureHandle) override;
    void DestroyAllSwapTextureSets(uint32_t unPid) override;
    void GetNextSwapTextureSetIndex(vr::SharedTextureHandle_t sharedTextureHandles[2], uint32_t(*pIndices)[2]) override;
    void SubmitLayer(const SubmitLayerPerEye_t(&perEye)[2]) override;
    void Present(vr::SharedTextureHandle_t syncTexture) override;

private:
    struct TextureSet {
        uint32_t pid = 0;
        Microsoft::WRL::ComPtr<ID3D11Texture2D> textures[3];
        HANDLE handles[3]{};
    };

    bool EnsureDevice();
    bool EnsureVideoConnected();
    ID3D11Texture2D* GetTexture(HANDLE handle);
    void CaptureAndSend();
    void CaptureEye(ID3D11Texture2D* texture, std::vector<uint8_t>& output, uint32_t outputWidth, uint32_t outputHeight, uint32_t offsetX);
    void BlendFrame(std::vector<uint8_t>& destination, const std::vector<uint8_t>& source);
    bool SendAll(const char* data, size_t size);
    bool SendFrame(const std::vector<uint8_t>& rgba, uint32_t width, uint32_t height);
    void CloseVideo();

    Microsoft::WRL::ComPtr<ID3D11Device> device_;
    Microsoft::WRL::ComPtr<ID3D11DeviceContext> context_;
    std::map<HANDLE, std::pair<TextureSet*, int>> handleMap_;
    std::mutex mutex_;
    static constexpr uint32_t MAX_SUBMITTED_LAYERS = 8;
    vr::IVRDriverDirectModeComponent::SubmitLayerPerEye_t submittedEyes_[MAX_SUBMITTED_LAYERS][2]{};
    uint32_t submittedCount_ = 0;
    SOCKET videoSocket_ = INVALID_SOCKET;
    bool wsaStarted_ = false;
};
