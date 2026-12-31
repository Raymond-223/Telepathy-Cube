# `repo/` 迁移至 ESP32-S3 阻塞 Bug 与补丁计划

> 历史记录：本文件为 →迁移前的补丁草案，当前 `apps/firmware_esp32s3/` 已合并主干。可按需将 `config.h:kPitchSoftMaxDeg` 调至 `22.0f`。

---

## 1. 阻塞与风险总览（22 项，按严重级排序）

| # | 严重级 | 文件:行号 | 问题简述 | 后果 |
| :---: | :---: | :--- | :--- | :--- |
| 1 | **P0 编译** | `libs/hal_contract/CMakeLists.txt:3` | 使用 `add_library(hal_contract INTERFACE)`，无 `idf_component_register` | `idf.py build` 直接失败，组件无法注册 |
| 2 | **P0 编译** | `libs/pet_core/CMakeLists.txt:3` | 使用 `add_library(pet_core STATIC ...)`，无 `idf_component_register` | `idf.py build` 直接失败，组件无法注册 |
| 3 | **P0 链接** | `apps/firmware_esp32p4/main/app_main.cpp:92` | 调用 `fw::init_board_hal(g_board)`，但全目录**无 `.cpp` 实现** | 链接报 `undefined reference to fw::init_board_hal` |
| 4 | **P0 链接** | `libs/pet_core/include/pet/blitter_sw.h:42` + `app_main.cpp:15` | `uint16_t fb_[480*480]`（**450 KiB**）静态驻留 `PetEngine` 成员，位于内部 DRAM | ESP32-S3 仅 ~320–340 KiB 可用 DRAM，**`dram0_0_seg overflowed` 必败** |
| 5 | **P0 配置** | `apps/firmware_esp32p4/sdkconfig.defaults:2,4,5` | 目标仍为 `esp32p4`、PSRAM `32 MB`、Flash `32 MB` | 与 `ESP32-S3-N16R8`（16 MB Flash / 8 MB Octal PSRAM）完全冲突 |
| 6 | **P0 工程** | `apps/firmware_esp32p4/CMakeLists.txt:3` | 路径仍归属 `firmware_esp32p4`，且未按目标条件包含 ESP32-S3 组件/SPI 驱动 | 应新建 `apps/firmware_esp32s3` 或参数化目标目录 |
| 7 | **P0 显色** | `libs/hal_contract/include/hal/blitter.h:15` | RGB565 存储为小端序且采用 `& 0xF8u` 直接截断（非四舍五入/无抖动） | QSPI (`CO5300`) 大端传输时颜色全花；暗部 `StarrySky` 仅剩 13 条台阶色带 |
| 8 | **P1 机械** | `libs/pet_core/include/pet/config.h:18` | `kPitchSoftMaxDeg = 25.0f` | 超出 Route A **`18.0°`** 硬包络，需收紧至 `18.0f` |
| 9 | **P1 机械** | `libs/pet_core/include/pet/config.h:24` + `pet_engine.cpp:427` | `kPetNuzzlePitchDeg = 17.5f`，再叠加 `+ sin(...) * 2.2f` = **`19.7°`** | 抚摸撒娇动画 **`43.2%`** 时间被硬削顶成死平台 |
| 10 | **P1 机械** | `libs/pet_core/src/activities/activity_star_catch.cpp:55` | `catching ? 21.0f : 15.5f` | 捉星星高潮 **`14.9%`** 时间削顶于 `18.0°`（超限 `+3.0°`） |
| 11 | **P1 机械** | `libs/pet_core/src/activities/activity_bubbles.cpp:42` | `12.5f + cos(...) * 4.5f` = **`17.0°`** | 距 `18.0°` 仅余 `1.0°`，建议下调均值避免过冲撞限 |
| 12 | **P1 噪声** | `libs/pet_core/src/engine/pet_engine.cpp:513` + `motion_mapper.cpp:184` | `Dream` 持续发送 `sin()*5°` 舵机摆动且 `torque_enable` 永真 | 卧室夜间持续出现 `STS3032` 啸叫与齿隙轻响，`<35 dBA` 必败 |
| 13 | **P1 力交互** | `libs/pet_core/include/pet/config.h:33` | `kComplianceTriggerDeg = 6.5f`（为 `STS3032` 回差 `0.5°` 的 13 倍） | 历史 3 点垫 `0.68/0.52 N` 极易翻倒；**连续硅胶环（`430.0 g, ~1.17 kg·cm` 打滑、`1.74/1.30 N` PASS）**下仍远低于 `STS3032` 堵转 `3.50 kg·cm`，现 `repo/` 已迁至 `2.8°` + `320 mA` 双判据 |
| 14 | **P1 分辨率** | `libs/pet_core/include/pet/config.h:8` + `activity_star_catch.cpp:76` + `activity_fish.cpp:76` | 硬编码 `480×480` 及中心 `240`；`StarCatch` 最远 `255.7 px`、`Fish` 波纹 `240.0 px` | 在 `466×466` 圆屏（`R = 233 px`）上星星与水波纹**直接被表圈裁出屏外** |
| 15 | **P1 状态机** | `libs/pet_core/src/engine/pet_engine.cpp:145,156,266,276` | `trigger_shake()`/`set_upside_down()` 未暂停活动；`PhysReact` 提前 `return` 未更新 `last_touch_down_` 与 `was_user_present_` | 摇晃/倒置恢复后 `on_resume()` 漏调、光环染色残留，恢复瞬间误触发迎宾/漏检触摸沿 |
| 16 | **P1 状态机** | `libs/pet_core/src/engine/pet_engine.cpp:106` | `set_debug_overrides` 切 `force_dream` 未调当前活动 `on_pause()` | 调试切梦境后状态与活动暂停标志失步 |
| 17 | **P2 实时** | `apps/firmware_esp32p4/main/app_main.cpp:82` | 循环尾用 `vTaskDelay(pdMS_TO_TICKS(16))` 而非 `vTaskDelayUntil` | 每帧多睡 16 ms；235 ms 梦境帧跌至 `3.6 fps`，常规帧严重漂移 |
| 18 | **P2 音频** | `apps/firmware_esp32p4/main/app_main.cpp:47` | `int16_t audio_chunk[368]`（仅 `16.69 ms` 缓冲）与渲染同线程串行 | 任何 **`<59.9 FPS`** 场景必然发生 I2S 欠载爆音/断续 |
| 19 | **P2 稳定** | `libs/pet_core/src/engine/pet_engine.cpp:622` | `substeps = ceil(scaled_total / 0.02f)`，无上限（`30×`×`0.5 s` = **750 子步!**） | 瞬时卡顿或加速模式引发死亡螺旋并触发 FreeRTOS Task WDT 复位 |
| 20 | **P2 性能** | `libs/pet_core/src/dreams/dream_composer.cpp:179,223` + `blitter_sw.cpp:104,380` | 3 条高斯带跑 ~20 万次 `std::exp` + 列主序访存 PSRAM；全屏 `sqrtf` 暗角；`clear()` 恒标全屏脏区 | 梦境渲染 `235 ms`；脏矩形优化 100% 失效 |
| 21 | **P2 音频/遥测** | `libs/pet_core/src/audio/sound_mapper.cpp:154` + `telemetry.cpp:10` | 逐采样调用 `std::pow`；热循环 `snprintf` 格式化 `double` 浮点 | 吃掉 CPU 周期并隐含新库堆/栈压力 |
| 22 | **P3 一致性** | `pet/motion_mapper.h:25`、`pet/types.h:139,147`、`hal/sensor_source.h:21`、`app_main.cpp:97`、`tests/test_pet_core.cpp:154,343` | 默认俯仰 `6.5f` 与 `7.0f` 不一致；`sensor_source.h` 仍描述 mmWave 且无 ToF `status`/`valid`；Core 0/1 任务职责与双缓冲不匹配；`test_pet_core.cpp` 仍未覆盖 `18°` 上限与圆屏裁剪 | 接口文档漂移、单测未能拦截回归 |

> 附带观察：`libs/pet_core/src/lighting/halo_light_mapper.cpp:65` 使用 `std::floor` 下取整保证 `≤450 mA`（**正确，保留**），但需确认与 `SK6812-MINI-E` 实测单通道电流标定值一致。`apps/firmware_esp32p4/main/spsc_queue.h:45` 使用 `alignas(64)`（Xtensa cache line 为 `32 B`，无害但浪费 32 B 填充，可改为 `alignas(32)`）。

---

## 2. 分项修复补丁代码示例（Unified Diff 风格）

### 2.1 [P0] ESP-IDF 组件注册（`libs/hal_contract` & `libs/pet_core`）

```cmake
# libs/hal_contract/CMakeLists.txt (兼容 ESP-IDF 与桌面 CMake 双构建)
if(ESP_PLATFORM)
    idf_component_register(INCLUDE_DIRS "include")
    return()
endif()
cmake_minimum_required(VERSION 3.20)
add_library(hal_contract INTERFACE)
target_include_directories(hal_contract INTERFACE "${CMAKE_CURRENT_SOURCE_DIR}/include")
target_compile_features(hal_contract INTERFACE cxx_std_20)
```

```cmake
# libs/pet_core/CMakeLists.txt (ESP-IDF 分支)
if(ESP_PLATFORM)
    idf_component_register(
        SRCS
            "src/engine/pet_engine.cpp"
            "src/activities/activity_star_catch.cpp"
            "src/activities/activity_sculpt.cpp"
            "src/activities/activity_plant.cpp"
            "src/activities/activity_read.cpp"
            "src/activities/activity_paint.cpp"
            "src/activities/activity_fish.cpp"
            "src/activities/activity_bubbles.cpp"
            "src/activities/activity_daydream.cpp"
            "src/activities/activity_nap.cpp"
            "src/dreams/dream_presets.cpp"
            "src/dreams/dream_composer.cpp"
            "src/gfx/blitter_sw.cpp"
            "src/gfx/creature_sdf.cpp"
            "src/motion/motion_mapper.cpp"
            "src/lighting/halo_light_mapper.cpp"
            "src/audio/sound_mapper.cpp"
            "src/telemetry/telemetry.cpp"
        INCLUDE_DIRS "include"
        PRIV_INCLUDE_DIRS "src"
        REQUIRES hal_contract
    )
    target_compile_features(${COMPONENT_LIB} PUBLIC cxx_std_20)
    target_compile_options(${COMPONENT_LIB} PRIVATE -O3 -ffast-math -fno-exceptions -fno-rtti)
    return()
endif()
```

### 2.2 [P0] `sdkconfig.defaults`（切换至 `ESP32-S3-N16R8`）

```diff
--- a/apps/firmware_esp32p4/sdkconfig.defaults
+++ b/apps/firmware_esp32s3/sdkconfig.defaults
@@ -1,8 +1,14 @@
-# Telepathy-Cube — ESP32-P4 (32MB PSRAM, 32MB Flash)
-CONFIG_IDF_TARGET="esp32p4"
+# Telepathy-Cube — ESP32-S3-WROOM-1-N16R8 (16MB Flash, 8MB Octal PSRAM)
+CONFIG_IDF_TARGET="esp32s3"
+CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ_240=y
 CONFIG_SPIRAM=y
-CONFIG_SPIRAM_SIZE=33554432
-CONFIG_ESPTOOLPY_FLASHSIZE_32MB=y
+CONFIG_SPIRAM_MODE_OCT=y
+CONFIG_SPIRAM_SPEED_80M=y
+CONFIG_SPIRAM_USE_MALLOC=y
+CONFIG_ESPTOOLPY_FLASHSIZE_16MB=y
+CONFIG_ESPTOOLPY_FLASHMODE_QIO=y
+CONFIG_ESPTOOLPY_FLASHFREQ_80M=y
 CONFIG_FREERTOS_HZ=1000
+CONFIG_ESP_TASK_WDT_TIMEOUT_S=5
 CONFIG_COMPILER_CXX_EXCEPTIONS=n
 CONFIG_COMPILER_CXX_RTTI=n
```

### 2.3 [P0] 帧缓冲迁出 DRAM + 双缓冲 + RGB565 大端支持（`blitter_sw.h`）

```diff
--- a/libs/pet_core/include/pet/blitter_sw.h
+++ b/libs/pet_core/include/pet/blitter_sw.h
@@ -10,12 +10,14 @@
 class SoftwareBlitter final : public hal::IBlitter {
 public:
     SoftwareBlitter();
+    // 外部注入双帧缓冲（ESP32-S3 必须位于 Octal PSRAM，避免 424 KiB 爆掉内部 DRAM）
+    void set_framebuffer_target(uint16_t* ext_fb, bool big_endian_output = false) noexcept;
@@ -40,6 +42,10 @@
 private:
-    alignas(16) uint16_t fb_[cfg::kScreenWidth * cfg::kScreenHeight]{};
+    uint16_t* fb_{nullptr};
+#ifndef ESP_PLATFORM
+    alignas(16) uint16_t desktop_fb_[cfg::kScreenWidth * cfg::kScreenHeight]{};
+#endif
+    bool big_endian_output_{false};
+    hal::Rect prev_dirty_{};
     hal::Rect dirty_{};
 };
```

> 说明：`clear(0)` 改为仅清除 `prev_dirty_`，再置 `dirty_ = prev_dirty_`，彻底激活脏矩形增量刷新。同时须在 `apps/firmware_esp32s3/main/` 提供完整的 `hal_esp32s3.cpp` 实现 `fw::init_board_hal(BoardHal&)`（包含 `CO5300`、`STS3032`、`VL53L5CX`、`ICM-42688-P`、`BH1750`、`RMT Halo`、`I2S` 驱动绑定）。

### 2.4 [P1] 尺寸与 Pitch 上限对齐 Route A（`config.h` + `pet_engine.cpp` + `activities`）

```diff
--- a/libs/pet_core/include/pet/config.h
+++ b/libs/pet_core/include/pet/config.h
@@ -5,26 +5,29 @@
-// Screen specification: 480x480 IPS RGB565
-inline constexpr int kScreenWidth = 480;
-inline constexpr int kScreenHeight = 480;
+// Screen specification: Route A 1.75" circular AMOLED CO5300 RGB565
+inline constexpr int kScreenWidth = 466;
+inline constexpr int kScreenHeight = 466;
+inline constexpr bool kCircularDisplay = true;
+inline constexpr int kScreenSafeRadiusPx = 216;  // 留 17 px 边缘防圆屏裁切
@@ -15,15 +18,16 @@
 inline constexpr float kYawSoftMinDeg = -60.0f;
 inline constexpr float kYawSoftMaxDeg = 60.0f;
 inline constexpr float kPitchSoftMinDeg = -10.0f;
-inline constexpr float kPitchSoftMaxDeg = 25.0f;
+inline constexpr float kPitchSoftMaxDeg = 18.0f;   // Route A (#38) 硬干涉裕量包络
 inline constexpr float kMechHardStopYawDeg = 65.0f;
 
 // Companion default posture (slightly looking up at user)
 inline constexpr float kCompanionPitchDeg = 7.0f;
 inline constexpr float kSleepDroopPitchDeg = -8.0f;
-inline constexpr float kPetNuzzlePitchDeg = 17.5f;
+inline constexpr float kPetNuzzlePitchDeg = 14.5f; // +1.8° 摆幅 = 16.3°，留 1.7° 裕量
 
 // Force compliance & stall protection
-inline constexpr float kComplianceTriggerDeg = 6.5f;
+inline constexpr float kComplianceTriggerDeg = 2.8f; // ~5.6× STS3032 0.5° 回差，避免整机先滑移
+inline constexpr float kComplianceCurrentMa = 320.0f; // 叠加电流突变辅助判别
+inline constexpr float kSleepTorqueOffDelayS = 1.5f; // 垂头稳态 1.5s 后关闭舵机扭矩彻底静音
```

```diff
--- a/libs/pet_core/src/engine/pet_engine.cpp
+++ b/libs/pet_core/src/engine/pet_engine.cpp
@@ -106,6 +106,10 @@
     if (dream_changed) {
+        if (state_ == PetState::IdleLife && !activity_paused_) {
+            activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
+            activity_paused_ = true;
+        }
         state_ = PetState::Dream;
@@ -145,6 +149,10 @@
 void PetEngine::trigger_shake() {
+    if (state_ == PetState::IdleLife && !activity_paused_) {
+        activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
+        activity_paused_ = true;
+    }
     state_ = PetState::PhysReact;
@@ -156,6 +164,10 @@
 void PetEngine::set_upside_down(bool upside_down) {
     if (upside_down && !was_upside_down_) {
+        if (state_ == PetState::IdleLife && !activity_paused_) {
+            activities_[static_cast<std::size_t>(current_activity_)]->on_pause(activity_ctx_);
+            activity_paused_ = true;
+        }
         state_ = PetState::PhysReact;
@@ -276,6 +288,8 @@
     if (state_ == PetState::PhysReact) {
         update_phys_react(sensor, dt);
+        last_touch_down_ = sensor.touch_down;
+        was_user_present_ = sensor.user_present;
         return;
     }
@@ -427,1 +441,1 @@
-        motion_target_.pitch_deg = cfg::kPetNuzzlePitchDeg + std::sin(sim_time_s_ * 2.8f) * 2.2f;
+        motion_target_.pitch_deg = cfg::kPetNuzzlePitchDeg + std::sin(sim_time_s_ * 2.8f) * 1.8f;
@@ -513,3 +529,4 @@
-        motion_target_.yaw_deg = std::sin(sim_time_s_ * 0.25f) * 5.0f;
+        motion_target_.yaw_deg = 0.0f;          // 梦境禁止舵机微动，保持卧室绝对安静
         motion_target_.pitch_deg = cfg::kSleepDroopPitchDeg;
-        motion_target_.max_speed_dps = 14.0f;
+        motion_target_.torque_ratio = 0.0f;     // 由 MotionMapper 在稳态后发送 TORQUE_ENABLE=0
@@ -551,1 +568,1 @@
-            motion_target_.pitch_deg = 16.0f;
+            motion_target_.pitch_deg = 15.0f;   // 留 3° 裕量
@@ -622,1 +640,2 @@
-    const int substeps = std::max(1, static_cast<int>(std::ceil(scaled_total / 0.02f)));
+    const int raw_steps = std::max(1, static_cast<int>(std::ceil(scaled_total / 0.02f)));
+    const int substeps = std::min(raw_steps, 4);  // 严控最大 4 子步，防看门狗复位
```

```diff
--- a/libs/pet_core/src/activities/activity_star_catch.cpp
+++ b/libs/pet_core/src/activities/activity_star_catch.cpp
@@ -55,1 +55,1 @@
-        ctx.motion_target.pitch_deg = catching ? 21.0f : 15.5f;
+        ctx.motion_target.pitch_deg = catching ? 16.5f : 13.0f;
@@ -76,1 +76,1 @@
-        const float star_x = 240.0f + std::sin(ctx.local_time_s * 1.15f) * 165.0f;
+        const float star_x = (cfg::kScreenWidth * 0.5f) + std::sin(ctx.local_time_s * 1.15f) * 130.0f;
```

```diff
--- a/libs/pet_core/src/activities/activity_bubbles.cpp
+++ b/libs/pet_core/src/activities/activity_bubbles.cpp
@@ -42,1 +42,1 @@
-        ctx.motion_target.pitch_deg = 12.5f + std::cos(ctx.local_time_s * 1.3f) * 4.5f;
+        ctx.motion_target.pitch_deg = 11.5f + std::cos(ctx.local_time_s * 1.3f) * 3.5f; // max 15.0°
```

```diff
--- a/libs/pet_core/src/activities/activity_fish.cpp
+++ b/libs/pet_core/src/activities/activity_fish.cpp
@@ -76,1 +76,1 @@
-        b.draw_arc(368.0f, 404.0f, 18.0f + std::fmod(ctx.local_time_s * 12.0f, 14.0f), 2.0f, 0.0f, 6.283f, ripple, 110);
+        b.draw_arc(340.0f, 384.0f, 14.0f + std::fmod(ctx.local_time_s * 12.0f, 12.0f), 2.0f, 0.0f, 6.283f, ripple, 110);
```

> 同时需把其余 6 个活动与 `creature_sdf.cpp`、`dream_composer.cpp` 中的硬编码 `240.0f / 480.0f / 540.0f` 统一替换为 `cfg::kScreenWidth * 0.5f` 与 `cfg::kScreenWidth`（缩放比例 `466/480 = 0.9708`）。

### 2.5 [P1] `MotionMapper` 睡眠断扭与唤醒无冲击同步（`motion_mapper.cpp`）

```diff
--- a/libs/pet_core/src/motion/motion_mapper.cpp
+++ b/libs/pet_core/src/motion/motion_mapper.cpp
@@ -183,2 +183,10 @@
     out.servo_cmd.pitch_torque_ratio = torque_ratio;
-    out.servo_cmd.torque_enable = !stall_active_;
+    const bool sleep_idle = (target.torque_ratio <= 0.01f) &&
+                            (std::fabs(safe_yaw_target - yaw_deg_) < 0.8f) &&
+                            (std::fabs(safe_pitch_target - pitch_deg_) < 0.8f);
+    // 稳态保持 1.5 s 后彻底断扭；唤醒瞬间须由 HAL 先同步编码器当前角再使能
+    if (sleep_idle) sleep_settle_s_ += dt; else sleep_settle_s_ = 0.0f;
+    const bool silent_off = (sleep_settle_s_ >= cfg::kSleepTorqueOffDelayS);
+    out.servo_cmd.torque_enable = (!stall_active_) && (!silent_off);
     return out;
```

### 2.6 [P2] 任务周期漂移与 I2S 音频解耦（`app_main.cpp`）

```diff
--- a/apps/firmware_esp32p4/main/app_main.cpp
+++ b/apps/firmware_esp32s3/main/app_main.cpp
@@ -44,6 +44,7 @@
-    constexpr uint32_t kFrameMs = 16;  // ~60 Hz
-    int16_t audio_chunk[368]{};
+    constexpr TickType_t kFrameTicks = pdMS_TO_TICKS(16); // 目标 60 Hz (梦境 33 ms)
+    TickType_t last_wake = xTaskGetTickCount();
     // 音频移至独立 Core 0 `tc_audio` 任务，采用 1024 采样 (46.4 ms) 双缓冲直喂 I2S DMA！
@@ -80,3 +81,3 @@
-        vTaskDelay(pdMS_TO_TICKS(kFrameMs));
+        vTaskDelayUntil(&last_wake, kFrameTicks);  // 消除周期累积漂移；若超期需 reset last_wake
     }
```

### 2.7 [P2] 暗部 Dithering、LUT 与 `sound_mapper` 去 `std::pow`

- `hal/blitter.h:15` 新增 `from_rgb888_dither(r, g, b, x, y)`（Bayer `4×4` 阈值矩阵）与可选 `swap16` 字节序宏。
- `dream_composer.cpp:179` 改为查 256 项 `exp_lut[]` + 行主序半分辨 `233×233` 渲染，并用圆屏跳过四角；`dream_composer.cpp:223` 改为预计算径向 `uint8_t vig_lut[]`。
- `sound_mapper.cpp:154` 将 `std::pow(u, 1.4f)` 改为近似 `u * (0.4f + 0.6f * u)`（误差 `<0.03`，省 ~100 周期/采样）。
- `hal/sensor_source.h:21` 增加 `bool tof_valid{false}`、`uint8_t tof_sun_blind_pct{0}`、`bool sleep_servo_detached{false}`，并将注释从 `mmWave` 更新为 `VL53L5CX (optional LD2410)`。
- `pet/motion_mapper.h:25` 与 `pet/types.h:139,147` 统一改为 `cfg::kCompanionPitchDeg`。

---

## 3. 回归单测增补清单（`tests/test_pet_core.cpp`）

基于现有 `tests/test_pet_core.cpp`（第 `154` 行已引用 `kPitchSoftMaxDeg`，第 `343` 行 `g_track_allocs` 测零堆分配）：
1. 新增 `TEST_CASE(route_a_pitch_never_clips_in_any_activity_or_interact)`：遍历全部 9 个活动 + `PetPat` + `Eureka` 各跑 `20 s`，断言 **`max(motion_target.pitch_deg) <= 17.0f`**（至少留 `1.0°` 裕量）。
2. 新增 `TEST_CASE(circular_466_safe_zone_no_clipping)`：拦截 `IBlitter` 调用检查全部图元外接圆均 `≤ 233 px`（主体 `≤ 216 px`）。
3. 新增 `TEST_CASE(sleep_dream_detaches_servo_torque)`：断言进入 `Sleep` 稳态 `1.5 s` 后及整个 `Dream` 期间 **`servo_cmd.torque_enable == false`** 且 `yaw_deg == 0.0f`。
4. 新增 `TEST_CASE(phys_react_pauses_and_syncs_touch_edge)`：断言摇晃/倒置中按下又松开手指，恢复后不误触发新触摸沿，且 `on_resume()` 必被调用。
5. 新增 `TEST_CASE(substeps_capped_under_30x_lag_spike)`：设置 `time_scale = 30.0f` 并注入 `raw_dt = 0.5f`，断言单帧耗时有界、无状态跳变。
6. 保持 `zero_heap_allocation_in_hot_loop` 持续通过（含 `format_snapshot_json` 改为定点/轻量化格式化）。
