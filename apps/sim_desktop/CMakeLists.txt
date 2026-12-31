cmake_minimum_required(VERSION 3.20)

option(TELEPATHY_SIM_WITH_SDL "Enable SDL2 + OpenGL + Dear ImGui interactive window" ON)

add_executable(sim_desktop
    src/main.cpp
    src/desktop_renderer.cpp
    src/telemetry_bridge.cpp
)

target_link_libraries(sim_desktop PRIVATE pet_core)
target_compile_features(sim_desktop PRIVATE cxx_std_20)

if(WIN32)
    target_link_libraries(sim_desktop PRIVATE ws2_32)
endif()

if(TELEPATHY_SIM_WITH_SDL)
    include(FetchContent)

    find_package(OpenGL QUIET)
    find_package(SDL2 QUIET)

    if(NOT SDL2_FOUND)
        message(STATUS "SDL2 not found locally; fetching SDL2 release-2.30.11 via FetchContent...")
        set(SDL_TEST OFF CACHE BOOL "" FORCE)
        set(SDL_SHARED ON CACHE BOOL "" FORCE)
        set(SDL_STATIC OFF CACHE BOOL "" FORCE)
        FetchContent_Declare(
            SDL2
            GIT_REPOSITORY https://github.com/libsdl-org/SDL.git
            GIT_TAG release-2.30.11
            GIT_SHALLOW TRUE
        )
        FetchContent_MakeAvailable(SDL2)
    endif()

    FetchContent_Declare(
        imgui
        GIT_REPOSITORY https://github.com/ocornut/imgui.git
        GIT_TAG v1.91.6
        GIT_SHALLOW TRUE
    )
    FetchContent_MakeAvailable(imgui)

    add_library(imgui_sdl_gl STATIC
        ${imgui_SOURCE_DIR}/imgui.cpp
        ${imgui_SOURCE_DIR}/imgui_draw.cpp
        ${imgui_SOURCE_DIR}/imgui_tables.cpp
        ${imgui_SOURCE_DIR}/imgui_widgets.cpp
        ${imgui_SOURCE_DIR}/backends/imgui_impl_sdl2.cpp
        ${imgui_SOURCE_DIR}/backends/imgui_impl_opengl3.cpp
    )
    target_include_directories(imgui_sdl_gl PUBLIC
        ${imgui_SOURCE_DIR}
        ${imgui_SOURCE_DIR}/backends
    )
    target_link_libraries(imgui_sdl_gl PUBLIC SDL2::SDL2 OpenGL::GL)
    target_compile_features(imgui_sdl_gl PUBLIC cxx_std_20)

    target_compile_definitions(sim_desktop PRIVATE TELEPATHY_HAS_SDL_IMGUI)
    target_link_libraries(sim_desktop PRIVATE SDL2::SDL2main SDL2::SDL2 imgui_sdl_gl OpenGL::GL)

    if(WIN32 AND TARGET SDL2::SDL2)
        add_custom_command(TARGET sim_desktop POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_if_different
            $<TARGET_FILE:SDL2::SDL2>
            $<TARGET_FILE_DIR:sim_desktop>
        )
    endif()
endif()

if(MSVC)
    target_compile_options(sim_desktop PRIVATE /W4 /utf-8)
else()
    target_compile_options(sim_desktop PRIVATE -Wall -Wextra)
endif()
