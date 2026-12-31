#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>

#include "desktop_renderer.h"
#include "pet/config.h"
#include "pet/engine.h"
#include "telemetry_bridge.h"

#ifdef TELEPATHY_HAS_SDL_IMGUI
#include <SDL.h>
#include <SDL_opengl.h>
#ifndef GL_CLAMP_TO_EDGE
#define GL_CLAMP_TO_EDGE 0x812F
#endif
#ifndef GL_TEXTURE0
#define GL_TEXTURE0 0x84C0
#endif
#ifndef GL_VERTEX_SHADER
#define GL_VERTEX_SHADER 0x8B31
#endif
#ifndef GL_FRAGMENT_SHADER
#define GL_FRAGMENT_SHADER 0x8B30
#endif
#ifndef GL_COMPILE_STATUS
#define GL_COMPILE_STATUS 0x8B81
#endif
#ifndef GL_LINK_STATUS
#define GL_LINK_STATUS 0x8B82
#endif
#ifndef GL_UNSIGNED_SHORT_5_6_5
#define GL_UNSIGNED_SHORT_5_6_5 0x8363
#endif
#include <imgui.h>
#include <imgui_impl_opengl3.h>
#include <imgui_impl_sdl2.h>

struct GlApi {
    PFNGLCREATESHADERPROC createShader{};
    PFNGLSHADERSOURCEPROC shaderSource{};
    PFNGLCOMPILESHADERPROC compileShader{};
    PFNGLGETSHADERIVPROC getShaderiv{};
    PFNGLGETSHADERINFOLOGPROC getShaderInfoLog{};
    PFNGLDELETESHADERPROC deleteShader{};
    PFNGLCREATEPROGRAMPROC createProgram{};
    PFNGLATTACHSHADERPROC attachShader{};
    PFNGLLINKPROGRAMPROC linkProgram{};
    PFNGLGETPROGRAMIVPROC getProgramiv{};
    PFNGLGETPROGRAMINFOLOGPROC getProgramInfoLog{};
    PFNGLDELETEPROGRAMPROC deleteProgram{};
    PFNGLUSEPROGRAMPROC useProgram{};
    PFNGLGETUNIFORMLOCATIONPROC getUniformLocation{};
    PFNGLUNIFORM1IPROC uniform1i{};
    PFNGLUNIFORM1FPROC uniform1f{};
    PFNGLUNIFORM2FPROC uniform2f{};
    PFNGLUNIFORM3FVPROC uniform3fv{};
    PFNGLGENVERTEXARRAYSPROC genVertexArrays{};
    PFNGLBINDVERTEXARRAYPROC bindVertexArray{};
    PFNGLDELETEVERTEXARRAYSPROC deleteVertexArrays{};
    PFNGLACTIVETEXTUREPROC activeTexture{};

    bool load() {
        auto get = [](const char* n) { return SDL_GL_GetProcAddress(n); };
        createShader = reinterpret_cast<PFNGLCREATESHADERPROC>(get("glCreateShader"));
        shaderSource = reinterpret_cast<PFNGLSHADERSOURCEPROC>(get("glShaderSource"));
        compileShader = reinterpret_cast<PFNGLCOMPILESHADERPROC>(get("glCompileShader"));
        getShaderiv = reinterpret_cast<PFNGLGETSHADERIVPROC>(get("glGetShaderiv"));
        getShaderInfoLog = reinterpret_cast<PFNGLGETSHADERINFOLOGPROC>(get("glGetShaderInfoLog"));
        deleteShader = reinterpret_cast<PFNGLDELETESHADERPROC>(get("glDeleteShader"));
        createProgram = reinterpret_cast<PFNGLCREATEPROGRAMPROC>(get("glCreateProgram"));
        attachShader = reinterpret_cast<PFNGLATTACHSHADERPROC>(get("glAttachShader"));
        linkProgram = reinterpret_cast<PFNGLLINKPROGRAMPROC>(get("glLinkProgram"));
        getProgramiv = reinterpret_cast<PFNGLGETPROGRAMIVPROC>(get("glGetProgramiv"));
        getProgramInfoLog = reinterpret_cast<PFNGLGETPROGRAMINFOLOGPROC>(get("glGetProgramInfoLog"));
        deleteProgram = reinterpret_cast<PFNGLDELETEPROGRAMPROC>(get("glDeleteProgram"));
        useProgram = reinterpret_cast<PFNGLUSEPROGRAMPROC>(get("glUseProgram"));
        getUniformLocation = reinterpret_cast<PFNGLGETUNIFORMLOCATIONPROC>(get("glGetUniformLocation"));
        uniform1i = reinterpret_cast<PFNGLUNIFORM1IPROC>(get("glUniform1i"));
        uniform1f = reinterpret_cast<PFNGLUNIFORM1FPROC>(get("glUniform1f"));
        uniform2f = reinterpret_cast<PFNGLUNIFORM2FPROC>(get("glUniform2f"));
        uniform3fv = reinterpret_cast<PFNGLUNIFORM3FVPROC>(get("glUniform3fv"));
        genVertexArrays = reinterpret_cast<PFNGLGENVERTEXARRAYSPROC>(get("glGenVertexArrays"));
        bindVertexArray = reinterpret_cast<PFNGLBINDVERTEXARRAYPROC>(get("glBindVertexArray"));
        deleteVertexArrays = reinterpret_cast<PFNGLDELETEVERTEXARRAYSPROC>(get("glDeleteVertexArrays"));
        activeTexture = reinterpret_cast<PFNGLACTIVETEXTUREPROC>(get("glActiveTexture"));
        return createShader && shaderSource && compileShader && getShaderiv &&
               createProgram && attachShader && linkProgram && useProgram &&
               getUniformLocation && genVertexArrays && bindVertexArray && activeTexture;
    }
};
#endif

namespace {

struct AudioShared {
    std::mutex mutex;
    pet::PetEngine* engine{nullptr};
};

#ifdef TELEPATHY_HAS_SDL_IMGUI
void sdl_audio_cb(void* userdata, Uint8* stream, int len) {
    auto* shared = static_cast<AudioShared*>(userdata);
    auto* out = reinterpret_cast<int16_t*>(stream);
    const std::size_t count = static_cast<std::size_t>(len) / sizeof(int16_t);
    std::lock_guard<std::mutex> lock(shared->mutex);
    if (shared->engine) {
        shared->engine->fill_audio_pcm(out, count);
    } else {
        std::memset(stream, 0, static_cast<std::size_t>(len));
    }
}

GLuint compile_shader(const GlApi& gl, GLenum type, const char* src) {
    GLuint sh = gl.createShader(type);
    gl.shaderSource(sh, 1, &src, nullptr);
    gl.compileShader(sh);
    GLint ok = 0;
    gl.getShaderiv(sh, GL_COMPILE_STATUS, &ok);
    if (!ok) {
        char log[1024]{};
        gl.getShaderInfoLog(sh, sizeof(log), nullptr, log);
        std::fprintf(stderr, "Shader compile error: %s\n", log);
        gl.deleteShader(sh);
        return 0;
    }
    return sh;
}

GLuint create_studio_program(const GlApi& gl) {
    GLuint vs = compile_shader(gl, GL_VERTEX_SHADER, sim::studio_vertex_shader_glsl());
    GLuint fs = compile_shader(gl, GL_FRAGMENT_SHADER, sim::studio_fragment_shader_glsl());
    if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return 0;
    }
    GLuint prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    GLint ok = 0;
    gl.getProgramiv(prog, GL_LINK_STATUS, &ok);
    if (!ok) {
        char log[1024]{};
        gl.getProgramInfoLog(prog, sizeof(log), nullptr, log);
        std::fprintf(stderr, "Program link error: %s\n", log);
        gl.deleteProgram(prog);
        return 0;
    }
    return prog;
}
#endif

int run_snapshot_mode(const std::string& out_dir) {
    pet::PetEngine engine;
    sim::DesktopRenderer renderer;
    std::vector<uint8_t> rgba;

    const auto capture = [&](const std::string& name, float ambient_lux = 180.0f,
                             bool upside_down = false, float yaw_orbit = 14.0f) {
        engine.render();
        const auto snap = engine.snapshot();
        sim::RenderParams rp{};
        rp.width = 640;
        rp.height = 420;
        rp.yaw_deg = snap.yaw_deg;
        rp.pitch_deg = snap.pitch_deg;
        rp.camera_orbit_deg = yaw_orbit;
        rp.camera_elev_deg = 16.0f;
        rp.ambient_lux = ambient_lux;
        rp.upside_down = upside_down;
        renderer.render_rgba(engine.framebuffer(), engine.halo_frame(), rp, rgba);
        const std::string path = out_dir + "/" + name;
        if (!sim::DesktopRenderer::write_png_rgba(path.c_str(), rgba.data(), rp.width, rp.height)) {
            std::fprintf(stderr, "Failed to write %s\n", path.c_str());
            return false;
        }
        std::printf("Saved %s (state=%s, yaw=%.1f, pitch=%.1f, halo=%.1f mA, scale=%.2f)\n",
                    path.c_str(), pet::to_string(snap.state), snap.yaw_deg, snap.pitch_deg,
                    snap.halo_current_ma, snap.halo_throttle_scale);
        return true;
    };

    hal::SensorFrame s{};
    s.ambient_lux = 180.0f;

    // 1. Default resting companion posture (gentle upward gaze + warm amber halo)
    for (int i = 0; i < 65; ++i) engine.tick(s, 0.02f);
    if (!capture("01_companion_idle.png", 180.0f, false, 15.0f)) return 1;

    // 2. Petting / nuzzling (squint eyes + lifted head + warm glowing halo + blush)
    s.touch_down = true;
    s.touch_tap_pulse = true;
    s.user_bearing_x = 0.45f;
    engine.tick(s, 0.02f);
    s.touch_tap_pulse = false;
    for (int i = 0; i < 70; ++i) engine.tick(s, 0.02f);
    if (!capture("02_petting_purr.png", 180.0f, false, -14.0f)) return 1;
    s.touch_down = false;

    // 3. Deterministic Sleep -> Dream (Aurora nightlight glow in dark room)
    s.ambient_lux = 6.0f;
    pet::DebugOverrides ov{};
    ov.force_dream = true;
    ov.dream = pet::DreamId::Aurora;
    engine.set_debug_overrides(ov);
    for (int i = 0; i < 120; ++i) engine.tick(s, 0.04f);
    if (!capture("03_dream_aurora.png", 18.0f, false, 10.0f)) return 1;

    // 4. Dream StarrySky + rear angle showing stationary braided USB-C cable
    ov.dream = pet::DreamId::StarrySky;
    engine.set_debug_overrides(ov);
    for (int i = 0; i < 120; ++i) engine.tick(s, 0.04f);
    if (!capture("04_rear_usbc_starry.png", 35.0f, false, 148.0f)) return 1;

    // 5. Activity: StarCatch
    engine.reset();
    ov = {};
    ov.force_activity = true;
    ov.activity = pet::ActivityId::StarCatch;
    engine.set_debug_overrides(ov);
    s.ambient_lux = 180.0f;
    for (int i = 0; i < 140; ++i) engine.tick(s, 0.02f);
    if (!capture("05_activity_starcatch.png", 180.0f, false, 12.0f)) return 1;

    return 0;
}

}  // namespace

int main(int argc, char** argv) {
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--snapshot") == 0 && i + 1 < argc) {
            return run_snapshot_mode(argv[i + 1]);
        }
        if (std::strcmp(argv[i], "--smoke") == 0) {
            pet::PetEngine engine;
            hal::SensorFrame s{};
            for (int f = 0; f < 120; ++f) {
                engine.tick(s, 0.016f);
                engine.render();
            }
            char json[1024]{};
            const std::size_t n = pet::format_snapshot_json(engine.snapshot(), json, sizeof(json));
            std::printf("SMOKE OK: %s\n", n > 0 ? json : "(json err)");
            return n > 0 ? 0 : 1;
        }
    }

#ifndef TELEPATHY_HAS_SDL_IMGUI
    std::printf("sim_desktop built without SDL2/ImGui; running headless smoke test.\n");
    return run_snapshot_mode(".");
#else
    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_TIMER) != 0) {
        std::fprintf(stderr, "SDL_Init failed: %s\n", SDL_GetError());
        return 1;
    }

    SDL_GL_SetAttribute(SDL_GL_CONTEXT_FLAGS, 0);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);

    SDL_Window* window = SDL_CreateWindow(
        "Telepathy-Cube — Embodied Companion Simulator",
        SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
        1280, 780,
        SDL_WINDOW_OPENGL | SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI);
    if (!window) {
        std::fprintf(stderr, "SDL_CreateWindow failed: %s\n", SDL_GetError());
        SDL_Quit();
        return 1;
    }

    SDL_GLContext gl_ctx = SDL_GL_CreateContext(window);
    SDL_GL_MakeCurrent(window, gl_ctx);
    SDL_GL_SetSwapInterval(1);

    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImGuiIO& io = ImGui::GetIO();
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
    ImGui::StyleColorsDark();
    ImGuiStyle& st = ImGui::GetStyle();
    st.WindowRounding = 10.0f;
    st.FrameRounding = 6.0f;
    st.GrabRounding = 6.0f;
    st.Colors[ImGuiCol_WindowBg] = ImVec4(0.08f, 0.085f, 0.10f, 0.88f);
    st.Colors[ImGuiCol_HeaderHovered] = ImVec4(0.85f, 0.58f, 0.24f, 0.72f);
    st.Colors[ImGuiCol_ButtonHovered] = ImVec4(0.85f, 0.58f, 0.24f, 0.75f);
    st.Colors[ImGuiCol_SliderGrab] = ImVec4(0.92f, 0.66f, 0.28f, 0.88f);
    st.Colors[ImGuiCol_SliderGrabActive] = ImVec4(1.00f, 0.76f, 0.38f, 1.00f);

    // Load Windows Chinese UI font when present so Chinese debug labels render crisply
#ifdef _WIN32
    const char* cjk_candidates[] = {
        "C:\\Windows\\Fonts\\msyh.ttc",
        "C:\\Windows\\Fonts\\simhei.ttf"
    };
    for (const char* fp : cjk_candidates) {
        if (FILE* probe = std::fopen(fp, "rb")) {
            std::fclose(probe);
            io.Fonts->AddFontFromFileTTF(fp, 16.0f, nullptr, io.Fonts->GetGlyphRangesChineseSimplifiedCommon());
            break;
        }
    }
#endif

    ImGui_ImplSDL2_InitForOpenGL(window, gl_ctx);
    ImGui_ImplOpenGL3_Init("#version 330");

    // OpenGL resources (minimalist fullscreen triangle raymarcher)
    GlApi gl{};
    const bool gl_ok = gl.load();
    GLuint vao = 0;
    GLuint prog = 0;
    if (gl_ok) {
        gl.genVertexArrays(1, &vao);
        prog = create_studio_program(gl);
    } else {
        std::fprintf(stderr, "Failed to load OpenGL 3.3 procedures via SDL_GL_GetProcAddress.\n");
    }

    GLuint screen_tex = 0;
    glGenTextures(1, &screen_tex);
    glBindTexture(GL_TEXTURE_2D, screen_tex);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGB, pet::cfg::kScreenWidth, pet::cfg::kScreenHeight,
                 0, GL_RGB, GL_UNSIGNED_SHORT_5_6_5, nullptr);

    pet::PetEngine engine;
    AudioShared audio_shared{};
    audio_shared.engine = &engine;

    SDL_AudioSpec want{}, have{};
    want.freq = static_cast<int>(pet::cfg::kAudioSampleRateHz);
    want.format = AUDIO_S16SYS;
    want.channels = 1;
    want.samples = 512;
    want.callback = sdl_audio_cb;
    want.userdata = &audio_shared;
    SDL_AudioDeviceID audio_dev = SDL_OpenAudioDevice(nullptr, 0, &want, &have, 0);
    if (audio_dev != 0) {
        SDL_PauseAudioDevice(audio_dev, 0);
    }

    sim::DesktopRenderer cpu_hit_tester;
    sim::TelemetryBridge telemetry;

    bool show_drawer = false;  // Default clean observation mode! Toggle with Tab
    bool running = true;
    bool upside_down = false;
    bool dragging_twist = false;
    bool petting_hold = false;
    bool orbiting = false;
    bool telemetry_enabled = false;
    bool muted = false;
    int drag_start_x = 0, drag_start_y = 0;
    (void)drag_start_x;
    (void)drag_start_y;
    float twist_yaw = 0.0f, twist_pitch = 7.0f;
    float camera_orbit_deg = 12.0f;
    float camera_elev_deg = 16.0f;
    float time_scale = 1.0f;
    float manual_lux = 180.0f;
    bool use_manual_lux = false;
    float touch_hold_s = 0.0f;
    bool pending_tap = false;
    bool pending_shake = false;
    bool pending_righted = false;
    float shake_fx_s = 0.0f;
    float cursor_nx = 0.0f, cursor_ny = 0.0f;
    bool user_present = true;

    int expr_idx = 0;
    bool force_expr = false;
    int act_idx = 0;
    bool force_act = false;
    int dream_idx = 0;
    bool force_dream = false;

    uint64_t last_ticks = SDL_GetPerformanceCounter();
    const double perf_freq = static_cast<double>(SDL_GetPerformanceFrequency());
    float fps_smooth = 60.0f;

    while (running) {
        SDL_Event ev;
        while (SDL_PollEvent(&ev)) {
            ImGui_ImplSDL2_ProcessEvent(&ev);
            if (ev.type == SDL_QUIT) {
                running = false;
            } else if (ev.type == SDL_KEYDOWN && !ev.key.repeat) {
                if (ev.key.keysym.sym == SDLK_TAB) {
                    show_drawer = !show_drawer;
                } else if (ev.key.keysym.sym == SDLK_ESCAPE) {
                    running = false;
                }
            } else if (!io.WantCaptureMouse) {
                int win_w = 1280, win_h = 780;
                SDL_GetWindowSize(window, &win_w, &win_h);
                sim::RenderParams rp{};
                rp.width = win_w;
                rp.height = win_h;
                rp.yaw_deg = engine.motion_output().commanded_yaw_deg;
                rp.pitch_deg = engine.motion_output().commanded_pitch_deg;
                rp.camera_orbit_deg = camera_orbit_deg;
                rp.camera_elev_deg = camera_elev_deg;
                rp.upside_down = upside_down;

                if (ev.type == SDL_MOUSEMOTION) {
                    cursor_nx = std::clamp((ev.motion.x / std::max(1.0f, float(win_w))) * 2.0f - 1.0f, -1.0f, 1.0f);
                    cursor_ny = std::clamp((ev.motion.y / std::max(1.0f, float(win_h))) * 2.0f - 1.0f, -1.0f, 1.0f);
                    if (dragging_twist) {
                        twist_yaw = std::clamp(twist_yaw + static_cast<float>(ev.motion.xrel) * 0.45f, -60.0f, 60.0f);
                        twist_pitch = std::clamp(twist_pitch - static_cast<float>(ev.motion.yrel) * 0.35f, pet::cfg::kPitchSoftMinDeg, pet::cfg::kPitchSoftMaxDeg);
                    } else if (orbiting) {
                        camera_orbit_deg += static_cast<float>(ev.motion.xrel) * 0.4f;
                        camera_elev_deg = std::clamp(camera_elev_deg + static_cast<float>(ev.motion.yrel) * 0.25f, 4.0f, 52.0f);
                    }
                } else if (ev.type == SDL_MOUSEBUTTONDOWN && ev.button.button == SDL_BUTTON_LEFT) {
                    const auto hit = cpu_hit_tester.hit_test(ev.button.x, ev.button.y, rp);
                    if (hit == sim::HitRegion::CubeTop) {
                        petting_hold = true;
                        pending_tap = true;
                        touch_hold_s = 0.0f;
                    } else if (hit == sim::HitRegion::CubeBody) {
                        dragging_twist = true;
                        twist_yaw = engine.motion_output().commanded_yaw_deg;
                        twist_pitch = engine.motion_output().commanded_pitch_deg;
                        drag_start_x = ev.button.x;
                        drag_start_y = ev.button.y;
                    } else {
                        orbiting = true;
                    }
                } else if (ev.type == SDL_MOUSEBUTTONUP && ev.button.button == SDL_BUTTON_LEFT) {
                    petting_hold = false;
                    dragging_twist = false;
                    orbiting = false;
                }
            }
        }

        const uint64_t now_ticks = SDL_GetPerformanceCounter();
        const float dt = std::clamp(static_cast<float>((now_ticks - last_ticks) / perf_freq), 0.001f, 0.05f);
        last_ticks = now_ticks;
        fps_smooth = fps_smooth * 0.92f + (1.0f / dt) * 0.08f;

        if (petting_hold) touch_hold_s += dt;
        else touch_hold_s = 0.0f;

        if (shake_fx_s > 0.0f) shake_fx_s = std::max(0.0f, shake_fx_s - dt);

        hal::SensorFrame sensor{};
        sensor.ambient_lux = use_manual_lux ? manual_lux : 180.0f;
        sensor.user_present = user_present;
        sensor.user_bearing_x = cursor_nx;
        sensor.user_bearing_y = cursor_ny;
        sensor.touch_down = petting_hold;
        sensor.touch_tap_pulse = pending_tap;
        sensor.touch_hold_s = touch_hold_s;
        sensor.external_twist_active = dragging_twist;
        sensor.external_twist_yaw_deg = twist_yaw;
        sensor.external_twist_pitch_deg = twist_pitch;
        sensor.shake_event = pending_shake;
        sensor.upside_down = upside_down;
        sensor.righted_event = pending_righted;
        pending_tap = false;
        pending_shake = false;
        pending_righted = false;

        pet::PetSnapshot snap{};
        pet::HaloFrame hf{};
        {
            std::lock_guard<std::mutex> lock(audio_shared.mutex);
            engine.set_time_scale(time_scale);
            engine.set_audio_muted(muted);
            pet::DebugOverrides ov{};
            ov.force_expression = force_expr;
            ov.expression = static_cast<pet::ExpressionId>(expr_idx);
            ov.force_activity = force_act;
            ov.activity = static_cast<pet::ActivityId>(act_idx);
            ov.force_dream = force_dream;
            ov.dream = static_cast<pet::DreamId>(dream_idx);
            ov.manual_ambient_lux = use_manual_lux;
            ov.ambient_lux = manual_lux;
            engine.set_debug_overrides(ov);

            engine.tick(sensor, dt);
            engine.render();
            snap = engine.snapshot();
            hf = engine.halo_frame();
        }

        if (telemetry_enabled) {
            telemetry.tick_and_send(snap, dt);
        }

        // Upload live native RGB565 framebuffer to GPU texture
        int dw = 0, dh = 0;
        SDL_GL_GetDrawableSize(window, &dw, &dh);
        glViewport(0, 0, dw, dh);
        glBindTexture(GL_TEXTURE_2D, screen_tex);
        glPixelStorei(GL_UNPACK_ALIGNMENT, 2);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, pet::cfg::kScreenWidth, pet::cfg::kScreenHeight,
                        GL_RGB, GL_UNSIGNED_SHORT_5_6_5, engine.framebuffer());

        glClearColor(0.06f, 0.065f, 0.08f, 1.0f);
        glClear(GL_COLOR_BUFFER_BIT);

        if (prog != 0) {
            gl.useProgram(prog);
            gl.uniform2f(gl.getUniformLocation(prog, "uResolution"), static_cast<float>(dw), static_cast<float>(dh));
            gl.uniform1f(gl.getUniformLocation(prog, "uYawRad"), snap.yaw_deg * 0.01745329f);
            gl.uniform1f(gl.getUniformLocation(prog, "uPitchRad"), snap.pitch_deg * 0.01745329f);
            gl.uniform1f(gl.getUniformLocation(prog, "uOrbitRad"), camera_orbit_deg * 0.01745329f);
            gl.uniform1f(gl.getUniformLocation(prog, "uElevRad"), camera_elev_deg * 0.01745329f);
            gl.uniform1f(gl.getUniformLocation(prog, "uAmbientLux"), snap.ambient_lux);
            gl.uniform1f(gl.getUniformLocation(prog, "uShakeX"),
                         shake_fx_s > 0.0f ? std::sin(shake_fx_s * 42.0f) * 0.55f : 0.0f);
            gl.uniform1i(gl.getUniformLocation(prog, "uUpsideDown"), upside_down ? 1 : 0);
            gl.uniform1i(gl.getUniformLocation(prog, "uScreenTex"), 0);

            float halo_rgb[16 * 3]{};
            for (int i = 0; i < 16; ++i) {
                halo_rgb[i * 3 + 0] = hf.pixels[i].r / 255.0f;
                halo_rgb[i * 3 + 1] = hf.pixels[i].g / 255.0f;
                halo_rgb[i * 3 + 2] = hf.pixels[i].b / 255.0f;
            }
            gl.uniform3fv(gl.getUniformLocation(prog, "uHaloColors"), 16, halo_rgb);

            gl.activeTexture(GL_TEXTURE0);
            glBindTexture(GL_TEXTURE_2D, screen_tex);
            gl.bindVertexArray(vao);
            glDrawArrays(GL_TRIANGLES, 0, 3);
        }

        ImGui_ImplOpenGL3_NewFrame();
        ImGui_ImplSDL2_NewFrame();
        ImGui::NewFrame();

        // Collapsible debug drawer (Tab to toggle; hidden in default clean observation mode!)
        if (show_drawer) {
            ImGui::SetNextWindowPos(ImVec2(18, 18), ImGuiCond_FirstUseEver);
            ImGui::SetNextWindowSize(ImVec2(332, 640), ImGuiCond_FirstUseEver);
            if (ImGui::Begin("Telepathy-Cube 调试抽屉 (Tab 折叠)", &show_drawer)) {
                ImGui::Text("状态: %s | FPS: %.1f", pet::to_string(snap.state), fps_smooth);
                ImGui::Text("Yaw: %+.1f° | Pitch: %+.1f°", snap.yaw_deg, snap.pitch_deg);
                ImGui::Text("LED 电流: %.1f / 450.0 mA (限流: %.2f)", snap.halo_current_ma, snap.halo_throttle_scale);
                ImGui::Text("精力: %.0f%% | 活动: %s (%.0f%%)",
                            snap.mood.energy * 100.0f,
                            pet::to_string_zh(snap.activity),
                            snap.activity_progress * 100.0f);
                ImGui::Separator();

                ImGui::SliderFloat("时间倍率 (1x~30x)", &time_scale, 1.0f, 30.0f, "%.1fx");
                ImGui::Checkbox("静音", &muted);
                ImGui::SameLine();
                ImGui::Checkbox("靠近/在场", &user_present);
                ImGui::Separator();

                ImGui::Text("物理与环境事件");
                if (ImGui::Button("摇晃 (眩晕)")) { pending_shake = true; shake_fx_s = 0.8f; }
                ImGui::SameLine();
                if (ImGui::Button(upside_down ? "摆正 (舒缓)" : "倒置 (惊慌)")) {
                    upside_down = !upside_down;
                    if (!upside_down) pending_righted = true;
                }
                if (ImGui::Button("天黑 (入睡→梦境)")) { use_manual_lux = true; manual_lux = 5.0f; }
                ImGui::SameLine();
                if (ImGui::Button("天亮 (唤醒)")) { use_manual_lux = true; manual_lux = 200.0f; force_dream = false; }
                if (ImGui::Button("摸头轻拍")) { pending_tap = true; }
                ImGui::SameLine();
                if (ImGui::Button("彩蛋: 灵光一闪")) {
                    std::lock_guard<std::mutex> lock(audio_shared.mutex);
                    engine.trigger_easter_egg(pet::EasterEggId::Eureka);
                }
                ImGui::SliderFloat("视角水平旋转", &camera_orbit_deg, -180.0f, 180.0f, "%.0f°");
                ImGui::Separator();

                ImGui::Checkbox("强制预览表情", &force_expr);
                if (force_expr) {
                    static const char* expr_names[static_cast<int>(pet::ExpressionId::Count)];
                    for (int i = 0; i < static_cast<int>(pet::ExpressionId::Count); ++i)
                        expr_names[i] = pet::to_string(static_cast<pet::ExpressionId>(i));
                    ImGui::Combo("表情", &expr_idx, expr_names, static_cast<int>(pet::ExpressionId::Count));
                }

                ImGui::Checkbox("强制预览 9 种活动", &force_act);
                if (force_act) {
                    static const char* act_names[static_cast<int>(pet::ActivityId::Count)];
                    for (int i = 0; i < static_cast<int>(pet::ActivityId::Count); ++i)
                        act_names[i] = pet::to_string_zh(static_cast<pet::ActivityId>(i));
                    ImGui::Combo("活动", &act_idx, act_names, static_cast<int>(pet::ActivityId::Count));
                }

                ImGui::Checkbox("强制预览 10 种梦境", &force_dream);
                if (force_dream) {
                    static const char* drm_names[static_cast<int>(pet::DreamId::Count)];
                    for (int i = 0; i < static_cast<int>(pet::DreamId::Count); ++i)
                        drm_names[i] = pet::to_string_zh(static_cast<pet::DreamId>(i));
                    ImGui::Combo("梦境", &dream_idx, drm_names, static_cast<int>(pet::DreamId::Count));
                }
                ImGui::Separator();

                if (ImGui::Checkbox("开启 TelemetryBridge (UDP 30Hz)", &telemetry_enabled)) {
                    if (telemetry_enabled) telemetry.start("127.0.0.1", 9876);
                    else telemetry.stop();
                }
                if (telemetry_enabled) {
                    ImGui::Text("已发送 UDP 127.0.0.1:9876 包数: %llu",
                                static_cast<unsigned long long>(telemetry.packets_sent()));
                }
                ImGui::TextDisabled("交互提示: 点击头顶摸头 / 拖拽机身掰头 / 拖拽背景转视角");
            }
            ImGui::End();
        }

        ImGui::Render();
        ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
        SDL_GL_SwapWindow(window);
    }

    telemetry.stop();
    if (audio_dev != 0) SDL_CloseAudioDevice(audio_dev);
    glDeleteTextures(1, &screen_tex);
    if (prog != 0) gl.deleteProgram(prog);
    if (vao != 0) gl.deleteVertexArrays(1, &vao);
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplSDL2_Shutdown();
    ImGui::DestroyContext();
    SDL_GL_DeleteContext(gl_ctx);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return 0;
#endif
}
