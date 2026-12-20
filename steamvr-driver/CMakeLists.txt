cmake_minimum_required(VERSION 3.20)
project(nova_vr_driver LANGUAGES CXX)

if(NOT WIN32)
    message(FATAL_ERROR "The Nova VR OpenVR driver currently builds only on Windows")
endif()

set(OPENVR_SDK_DIR "" CACHE PATH "Path to the Valve OpenVR SDK")
if(NOT OPENVR_SDK_DIR)
    message(FATAL_ERROR "Set OPENVR_SDK_DIR to the Valve OpenVR SDK directory")
endif()

add_library(driver_nova_vr SHARED
    src/hmd_driver_factory.cpp
    src/device_provider.cpp
    src/hmd_device_driver.cpp
    src/direct_mode_component.cpp
)

target_compile_features(driver_nova_vr PRIVATE cxx_std_17)
target_include_directories(driver_nova_vr PRIVATE ${OPENVR_SDK_DIR}/headers)
target_link_libraries(driver_nova_vr PRIVATE ${OPENVR_SDK_DIR}/lib/win64/openvr_api.lib ws2_32 d3d11 dxgi)

set_target_properties(driver_nova_vr PROPERTIES
    PREFIX ""
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/output/drivers/nova_vr"
    RUNTIME_OUTPUT_DIRECTORY_DEBUG "${CMAKE_BINARY_DIR}/output/drivers/nova_vr"
    RUNTIME_OUTPUT_DIRECTORY_RELEASE "${CMAKE_BINARY_DIR}/output/drivers/nova_vr"
    RUNTIME_OUTPUT_DIRECTORY_RELWITHDEBINFO "${CMAKE_BINARY_DIR}/output/drivers/nova_vr"
    RUNTIME_OUTPUT_DIRECTORY_MINSIZEREL "${CMAKE_BINARY_DIR}/output/drivers/nova_vr"
)

add_custom_command(TARGET driver_nova_vr POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_BINARY_DIR}/output/drivers/nova_vr/resources"
    COMMAND ${CMAKE_COMMAND} -E copy "${CMAKE_CURRENT_SOURCE_DIR}/nova_vr/driver.vrdrivermanifest" "${CMAKE_BINARY_DIR}/output/drivers/nova_vr/"
    COMMAND ${CMAKE_COMMAND} -E copy "${CMAKE_CURRENT_SOURCE_DIR}/nova_vr/resources/driver.vrresources" "${CMAKE_BINARY_DIR}/output/drivers/nova_vr/resources/"
)
