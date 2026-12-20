#include "direct_mode_component.h"

#include <ws2tcpip.h>
#include <d3d11_4.h>

#include <algorithm>
#include <cstring>

NovaDirectModeComponent::NovaDirectModeComponent() {
    EnsureDevice();
}

NovaDirectModeComponent::~NovaDirectModeComponent() {
    CloseVideo();
    if (wsaStarted_) {
        WSACleanup();
    }
}

bool NovaDirectModeComponent::EnsureDevice() {
    if (device_ && context_) {
        return true;
    }
    HRESULT result = D3D11CreateDevice(
        nullptr,
        D3D_DRIVER_TYPE_HARDWARE,
        nullptr,
        0,
        nullptr,
        0,
        D3D11_SDK_VERSION,
        &device_,
        nullptr,
        &context_
    );
    if (FAILED(result)) {
        device_.Reset();
        context_.Reset();
        result = D3D11CreateDevice(
            nullptr,
            D3D_DRIVER_TYPE_WARP,
            nullptr,
            0,
            nullptr,
            0,
            D3D11_SDK_VERSION,
            &device_,
            nullptr,
            &context_
        );
    }
    if (FAILED(result) || !device_ || !context_) {
        return false;
    }
    Microsoft::WRL::ComPtr<ID3D11Multithread> multithread;
    if (SUCCEEDED(context_->QueryInterface(__uuidof(ID3D11Multithread), reinterpret_cast<void**>(multithread.GetAddressOf())))) {
        multithread->SetMultithreadProtected(TRUE);
    }
    return true;
}

bool NovaDirectModeComponent::EnsureVideoConnected() {
    if (videoSocket_ != INVALID_SOCKET) {
        return true;
    }
    if (!wsaStarted_) {
        WSADATA data{};
        if (WSAStartup(MAKEWORD(2, 2), &data) != 0) {
            return false;
        }
        wsaStarted_ = true;
    }
    videoSocket_ = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (videoSocket_ == INVALID_SOCKET) {
        return false;
    }
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_port = htons(8767);
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (connect(videoSocket_, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR) {
        CloseVideo();
        return false;
    }
    return true;
}

void NovaDirectModeComponent::CloseVideo() {
    if (videoSocket_ != INVALID_SOCKET) {
        closesocket(videoSocket_);
        videoSocket_ = INVALID_SOCKET;
    }
}

void NovaDirectModeComponent::CreateSwapTextureSet(uint32_t unPid, const SwapTextureSetDesc_t* pSwapTextureSetDesc, SwapTextureSet_t* pOutSwapTextureSet) {
    if (!pSwapTextureSetDesc || !pOutSwapTextureSet) {
        return;
    }
    for (int index = 0; index < 3; index++) {
        pOutSwapTextureSet->rSharedTextureHandles[index] = 0;
    }
    pOutSwapTextureSet->unTextureFlags = 0;
    if (!EnsureDevice()) {
        return;
    }
    std::lock_guard<std::mutex> lock(mutex_);
    TextureSet* set = new TextureSet();
    set->pid = unPid;
    auto cleanup = [&]() {
        for (int index = 0; index < 3; index++) {
            handleMap_.erase(set->handles[index]);
            pOutSwapTextureSet->rSharedTextureHandles[index] = 0;
        }
        delete set;
    };
    const DXGI_FORMAT format = static_cast<DXGI_FORMAT>(pSwapTextureSetDesc->nFormat);
    const bool depth = format == DXGI_FORMAT_R32G8X24_TYPELESS
        || format == DXGI_FORMAT_R32_TYPELESS
        || format == DXGI_FORMAT_D32_FLOAT
        || format == DXGI_FORMAT_D24_UNORM_S8_UINT
        || format == DXGI_FORMAT_D32_FLOAT_S8X24_UINT;
    D3D11_TEXTURE2D_DESC description{};
    description.ArraySize = 1;
    description.Width = pSwapTextureSetDesc->nWidth;
    description.Height = pSwapTextureSetDesc->nHeight;
    description.MipLevels = 1;
    description.SampleDesc.Count = pSwapTextureSetDesc->nSampleCount > 0 ? pSwapTextureSetDesc->nSampleCount : 1;
    description.SampleDesc.Quality = 0;
    description.Usage = D3D11_USAGE_DEFAULT;
    description.Format = format;
    description.BindFlags = depth ? D3D11_BIND_DEPTH_STENCIL : (D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET);
    description.MiscFlags = D3D11_RESOURCE_MISC_SHARED;

    for (int index = 0; index < 3; index++) {
        if (FAILED(device_->CreateTexture2D(&description, nullptr, &set->textures[index]))) {
            cleanup();
            return;
        }
        Microsoft::WRL::ComPtr<IDXGIResource> resource;
        if (FAILED(set->textures[index]->QueryInterface(__uuidof(IDXGIResource), reinterpret_cast<void**>(resource.GetAddressOf())))) {
            cleanup();
            return;
        }
        if (FAILED(resource->GetSharedHandle(&set->handles[index]))) {
            cleanup();
            return;
        }
        handleMap_[set->handles[index]] = {set, index};
        pOutSwapTextureSet->rSharedTextureHandles[index] = reinterpret_cast<vr::SharedTextureHandle_t>(set->handles[index]);
    }
}

void NovaDirectModeComponent::DestroySwapTextureSet(vr::SharedTextureHandle_t sharedTextureHandle) {
    std::lock_guard<std::mutex> lock(mutex_);
    const HANDLE handle = reinterpret_cast<HANDLE>(sharedTextureHandle);
    auto found = handleMap_.find(handle);
    if (found == handleMap_.end()) {
        return;
    }
    TextureSet* set = found->second.first;
    for (int index = 0; index < 3; index++) {
        handleMap_.erase(set->handles[index]);
    }
    delete set;
}

void NovaDirectModeComponent::DestroyAllSwapTextureSets(uint32_t unPid) {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<TextureSet*> sets;
    for (auto iterator = handleMap_.begin(); iterator != handleMap_.end();) {
        TextureSet* set = iterator->second.first;
        if (set && set->pid == unPid) {
            if (std::find(sets.begin(), sets.end(), set) == sets.end()) {
                sets.push_back(set);
            }
            iterator = handleMap_.erase(iterator);
        } else {
            ++iterator;
        }
    }
    for (TextureSet* set : sets) {
        delete set;
    }
}

void NovaDirectModeComponent::GetNextSwapTextureSetIndex(vr::SharedTextureHandle_t sharedTextureHandles[2], uint32_t(*pIndices)[2]) {
    (*pIndices)[0] = ((*pIndices)[0] + 1) % 3;
    (*pIndices)[1] = ((*pIndices)[1] + 1) % 3;
}

void NovaDirectModeComponent::SubmitLayer(const SubmitLayerPerEye_t(&perEye)[2]) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (submittedCount_ >= MAX_SUBMITTED_LAYERS) {
        return;
    }
    submittedEyes_[submittedCount_][0] = perEye[0];
    submittedEyes_[submittedCount_][1] = perEye[1];
    submittedCount_ += 1;
}

void NovaDirectModeComponent::Present(vr::SharedTextureHandle_t syncTexture) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (submittedCount_ == 0 || !EnsureDevice()) {
        return;
    }
    Microsoft::WRL::ComPtr<IDXGIKeyedMutex> syncMutex;
    bool syncAcquired = false;
    if (syncTexture) {
        Microsoft::WRL::ComPtr<ID3D11Texture2D> syncTexture2D;
        if (SUCCEEDED(device_->OpenSharedResource(
                reinterpret_cast<HANDLE>(syncTexture),
                __uuidof(ID3D11Texture2D),
                reinterpret_cast<void**>(syncTexture2D.GetAddressOf())))
            && SUCCEEDED(syncTexture2D->QueryInterface(__uuidof(IDXGIKeyedMutex), reinterpret_cast<void**>(syncMutex.GetAddressOf())))) {
            syncAcquired = SUCCEEDED(syncMutex->AcquireSync(0, 100));
        }
    }
    if (context_) {
        context_->Flush();
    }
    CaptureAndSend();
    if (syncAcquired) {
        syncMutex->ReleaseSync(0);
    }
    submittedCount_ = 0;
}

ID3D11Texture2D* NovaDirectModeComponent::GetTexture(HANDLE handle) {
    auto found = handleMap_.find(handle);
    if (found == handleMap_.end()) {
        return nullptr;
    }
    return found->second.first->textures[found->second.second].Get();
}

void NovaDirectModeComponent::CaptureAndSend() {
    if (!EnsureDevice() || !EnsureVideoConnected()) {
        return;
    }
    uint32_t outputWidth = 0;
    uint32_t outputHeight = 0;
    for (uint32_t layer = 0; layer < submittedCount_; layer++) {
        ID3D11Texture2D* left = GetTexture(reinterpret_cast<HANDLE>(submittedEyes_[layer][0].hTexture));
        ID3D11Texture2D* right = GetTexture(reinterpret_cast<HANDLE>(submittedEyes_[layer][1].hTexture));
        if (!left || !right) {
            continue;
        }
        D3D11_TEXTURE2D_DESC leftDescription{};
        D3D11_TEXTURE2D_DESC rightDescription{};
        left->GetDesc(&leftDescription);
        right->GetDesc(&rightDescription);
        outputWidth = leftDescription.Width + rightDescription.Width;
        outputHeight = (std::max)(leftDescription.Height, rightDescription.Height);
        break;
    }
    if (outputWidth == 0 || outputHeight == 0) {
        return;
    }

    std::vector<uint8_t> rgba(static_cast<size_t>(outputWidth) * outputHeight * 4, 0);
    bool hasFrame = false;
    for (uint32_t layer = 0; layer < submittedCount_; layer++) {
        ID3D11Texture2D* left = GetTexture(reinterpret_cast<HANDLE>(submittedEyes_[layer][0].hTexture));
        ID3D11Texture2D* right = GetTexture(reinterpret_cast<HANDLE>(submittedEyes_[layer][1].hTexture));
        if (!left || !right) {
            continue;
        }
        D3D11_TEXTURE2D_DESC leftDescription{};
        D3D11_TEXTURE2D_DESC rightDescription{};
        left->GetDesc(&leftDescription);
        right->GetDesc(&rightDescription);
        if (leftDescription.Width + rightDescription.Width != outputWidth
            || (std::max)(leftDescription.Height, rightDescription.Height) != outputHeight) {
            continue;
        }
        std::vector<uint8_t> layerRgba(rgba.size(), 0);
        CaptureEye(left, layerRgba, outputWidth, outputHeight, 0);
        CaptureEye(right, layerRgba, outputWidth, outputHeight, leftDescription.Width);
        if (!hasFrame) {
            rgba.swap(layerRgba);
            hasFrame = true;
        } else {
            BlendFrame(rgba, layerRgba);
        }
    }
    if (hasFrame) {
        SendFrame(rgba, outputWidth, outputHeight);
    }
}

void NovaDirectModeComponent::CaptureEye(ID3D11Texture2D* texture, std::vector<uint8_t>& output, uint32_t outputWidth, uint32_t outputHeight, uint32_t offsetX) {
    D3D11_TEXTURE2D_DESC description{};
    texture->GetDesc(&description);
    Microsoft::WRL::ComPtr<ID3D11Texture2D> source = texture;
    if (description.SampleDesc.Count > 1) {
        D3D11_TEXTURE2D_DESC resolveDescription = description;
        resolveDescription.SampleDesc.Count = 1;
        resolveDescription.SampleDesc.Quality = 0;
        resolveDescription.Usage = D3D11_USAGE_DEFAULT;
        resolveDescription.BindFlags = 0;
        resolveDescription.CPUAccessFlags = 0;
        resolveDescription.MiscFlags = 0;
        Microsoft::WRL::ComPtr<ID3D11Texture2D> resolved;
        if (FAILED(device_->CreateTexture2D(&resolveDescription, nullptr, &resolved))) {
            return;
        }
        context_->ResolveSubresource(resolved.Get(), 0, texture, 0, description.Format);
        source = resolved;
    }

    D3D11_TEXTURE2D_DESC stagingDescription = description;
    stagingDescription.SampleDesc.Count = 1;
    stagingDescription.SampleDesc.Quality = 0;
    stagingDescription.Usage = D3D11_USAGE_STAGING;
    stagingDescription.BindFlags = 0;
    stagingDescription.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    stagingDescription.MiscFlags = 0;
    Microsoft::WRL::ComPtr<ID3D11Texture2D> staging;
    if (FAILED(device_->CreateTexture2D(&stagingDescription, nullptr, &staging))) {
        return;
    }
    context_->CopyResource(staging.Get(), source.Get());
    D3D11_MAPPED_SUBRESOURCE mapped{};
    if (FAILED(context_->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &mapped))) {
        return;
    }

    const uint8_t* pixels = static_cast<const uint8_t*>(mapped.pData);
    for (uint32_t y = 0; y < description.Height && y < outputHeight; y++) {
        const uint8_t* row = pixels + static_cast<size_t>(y) * mapped.RowPitch;
        for (uint32_t x = 0; x < description.Width; x++) {
            const size_t destination = (static_cast<size_t>(y) * outputWidth + offsetX + x) * 4;
            if (destination + 3 >= output.size()) {
                continue;
            }
            uint8_t red = row[x * 4];
            uint8_t green = row[x * 4 + 1];
            uint8_t blue = row[x * 4 + 2];
            uint8_t alpha = row[x * 4 + 3];
            if (description.Format == DXGI_FORMAT_B8G8R8A8_UNORM) {
                output[destination] = blue;
                output[destination + 1] = green;
                output[destination + 2] = red;
            } else {
                output[destination] = red;
                output[destination + 1] = green;
                output[destination + 2] = blue;
            }
            output[destination + 3] = alpha;
        }
    }
    context_->Unmap(staging.Get(), 0);
}

void NovaDirectModeComponent::BlendFrame(std::vector<uint8_t>& destination, const std::vector<uint8_t>& source) {
    const size_t count = (std::min)(destination.size(), source.size());
    for (size_t offset = 0; offset + 3 < count; offset += 4) {
        const float alpha = source[offset + 3] / 255.0f;
        const float inverseAlpha = 1.0f - alpha;
        for (size_t channel = 0; channel < 3; channel++) {
            const float value = source[offset + channel] * alpha + destination[offset + channel] * inverseAlpha;
            destination[offset + channel] = static_cast<uint8_t>((std::min)(255.0f, value) + 0.5f);
        }
        const float alphaValue = source[offset + 3] + destination[offset + 3] * inverseAlpha;
        destination[offset + 3] = static_cast<uint8_t>((std::min)(255.0f, alphaValue) + 0.5f);
    }
}

bool NovaDirectModeComponent::SendAll(const char* data, size_t size) {
    size_t totalSent = 0;
    while (totalSent < size) {
        const int remaining = static_cast<int>(size - totalSent);
        const int sent = send(videoSocket_, data + totalSent, remaining, 0);
        if (sent <= 0) {
            return false;
        }
        totalSent += static_cast<size_t>(sent);
    }
    return true;
}

bool NovaDirectModeComponent::SendFrame(const std::vector<uint8_t>& rgba, uint32_t width, uint32_t height) {
    struct FrameHeader {
        char magic[4];
        uint32_t width;
        uint32_t height;
    };
    FrameHeader header{};
    std::memcpy(header.magic, "NOVA", 4);
    header.width = width;
    header.height = height;
    if (!SendAll(reinterpret_cast<const char*>(&header), sizeof(header))) {
        CloseVideo();
        return false;
    }
    if (!SendAll(reinterpret_cast<const char*>(rgba.data()), rgba.size())) {
        CloseVideo();
        return false;
    }
    return true;
}
