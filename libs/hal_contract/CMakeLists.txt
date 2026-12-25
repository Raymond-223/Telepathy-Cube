cmake_minimum_required(VERSION 3.20)

add_library(hal_contract INTERFACE)
target_include_directories(hal_contract INTERFACE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
)
target_compile_features(hal_contract INTERFACE cxx_std_20)
