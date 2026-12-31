cmake_minimum_required(VERSION 3.20)

set(PET_CORE_SOURCES
    src/engine/pet_engine.cpp
    src/activities/activity_star_catch.cpp
    src/activities/activity_sculpt.cpp
    src/activities/activity_plant.cpp
    src/activities/activity_read.cpp
    src/activities/activity_paint.cpp
    src/activities/activity_fish.cpp
    src/activities/activity_bubbles.cpp
    src/activities/activity_daydream.cpp
    src/activities/activity_nap.cpp
    src/dreams/dream_presets.cpp
    src/dreams/dream_composer.cpp
    src/gfx/blitter_sw.cpp
    src/gfx/creature_sdf.cpp
    src/motion/motion_mapper.cpp
    src/lighting/halo_light_mapper.cpp
    src/audio/sound_mapper.cpp
    src/telemetry/telemetry.cpp
)

if(ESP_PLATFORM)
    idf_component_register(
        SRCS ${PET_CORE_SOURCES}
        INCLUDE_DIRS "include"
        PRIV_INCLUDE_DIRS "src"
        REQUIRES hal_contract
    )
    if(NOT CMAKE_BUILD_EARLY_EXPANSION)
        target_compile_options(${COMPONENT_LIB} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-std=gnu++20>)
    endif()
    return()
endif()

add_library(pet_core STATIC ${PET_CORE_SOURCES})

target_include_directories(pet_core
    PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}/include"
    PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/src"
)

target_link_libraries(pet_core PUBLIC hal_contract)
target_compile_features(pet_core PUBLIC cxx_std_20)

if(MSVC)
    target_compile_options(pet_core PRIVATE /W4 /utf-8)
else()
    target_compile_options(pet_core PRIVATE -Wall -Wextra -Wpedantic)
endif()
