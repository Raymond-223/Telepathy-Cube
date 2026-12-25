cmake_minimum_required(VERSION 3.20)

project(TelepathyCubeV3 VERSION 3.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(TELEPATHY_BUILD_SIM "Build desktop simulator (SDL2 + OpenGL + Dear ImGui)" ON)
option(TELEPATHY_BUILD_TESTS "Build pet_core unit tests" ON)

add_subdirectory(libs/hal_contract)
add_subdirectory(libs/pet_core)

if(TELEPATHY_BUILD_TESTS)
    enable_testing()
    add_subdirectory(tests)
endif()

if(TELEPATHY_BUILD_SIM)
    add_subdirectory(apps/sim_desktop)
endif()
