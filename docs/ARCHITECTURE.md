# Telepathy-Cube 软件架构规范

## 1. 设计原则

- **单一核心共享**：`libs/pet_core` 为零平台依赖的纯 C++20 静态库，PC 模拟器（`apps/sim_desktop`）与 ESP32-S3 固件（`apps/firmware_esp32s3`）100% 共享同一份状态机、物理、渲染、运动、光晕与拟声代码。
- **单向数据流**：`ISensorSource` → `PetEngine::tick()` → (`CreaturePose`, `MotionTarget`, `ActivityContext`, `DreamComposer`) → `render()` / `update_motion()` / `update_lights()` / `fill_audio_pcm()` / `snapshot()`。
- **主循环零动态内存分配**：`tick()`、`render()`、`update_motion()`、`update_lights()`、`fill_audio_pcm()`、`format_snapshot_json()` 严格禁止 `new`、`malloc`、`std::vector` 扩容与 `std::string` 拼接；`tests/test_pet_core.cpp` 通过重载全局 `operator new` 验证热路径分配次数恒为 `0`。

## 2. 五主状态机与硬优先级

```mermaid
flowchart TD
    A["PhysReact (优先级 3)"] -->|摇晃眩晕 / 倒置惊慌 / 摆正舒缓| B["Sleep / Dream (优先级 2)"]
    B -->|30s 确定性入梦 / 10 种 4 层动态梦境| C["Interact (优先级 1)"]
    C -->|摸头呼噜 / 靠近打招呼 / 掰头卸力回看| D["IdleLife (优先级 0)"]
    D -->|9 种独立日常活动 + 冷却彩蛋| D
```

- **`PhysReact (3)`**：最高硬优先级，摇晃触发眩晕（`3.2 s` 后经舒缓恢复），倒置维持惊慌直到摆正。可抢占任意低优先级状态。
- **`Sleep / Dream (2)`**：环境光 `< 20 lux` 或精力 `≤ 8%` 时进入打哈欠（`2.4 s`，Pitch 缓垂至 `-8°`）→ 闭眼睡眠（默认 `30.0 s`，`config.h` 可调）→ **100% 必定进入动态梦境**。睡眠期间轻拍会发出轻柔呼噜并提升情绪愉悦度，但不会打破 `Sleep / Dream > Interact` 硬优先级；天亮（`≥ 60 lux` 且精力恢复）或显式唤醒才会退出。
- **`Interact (1)`**：摸头轻拍/持续抚摸、靠近问候、掰头顺从卸力与松手回看。打断 `IdleLife` 时调用 `on_pause()` 保留活动进度，结束时 `on_resume()` 无缝续演。
- **`IdleLife (0)`**：轮转执行 9 个独立 `IActivity` 插件，并配独立冷却随机彩蛋（偷瞄被发现吹口哨装没事、灵光一闪、钓鱼钓起旧靴子）。

## 3. 二阶弹簧阻尼物理模型

所有姿态量（视线 `gaze`、睁眼度 `eye_open`、果冻形变 `squash`、笑脸 `smile`、腮红 `blush`、歪头角 `head_tilt`）采用半隐式欧拉积分的二阶弹簧阻尼方程：

$$a = k(x_{\text{target}} - x) - c \cdot v$$

加速倍率（`1x～30x`）模式下，引擎自动执行最大步长 `20 ms` 的子步细分，确保高倍率下系统无条件数值稳定且不发生发散。

## 4. 四维联动子系统

1. **9 个独立日常活动 (`libs/pet_core/src/activities/`)**  
   捉星星、雕刻、种花、看书、画画、钓鱼、吹泡泡、发呆、打盹。每文件独立 `< 150` 行，统一实现 `IActivity` 接口，同时输出屏幕绘景、底座微动目标、光晕色调与拟声事件。
2. **统一 4 层 `DreamComposer` + 10 种 `DreamPreset`**  
   - Layer 0：天空垂直渐变  
   - Layer 1：远/中景正弦波形视差山脊与极光/云带丝带  
   - Layer 2：固定容量 `ParticlePool<128>`（萤火、花瓣、气泡、星屑、斜雨）  
   - Layer 3：前景呼吸暗角与柔化闭眼轮廓  
   支持 10 种梦境预设（星空、旷野、云海、极光、深海、森林、雨夜、花海、浮空岛、幻境）间 `2.0 s` 平滑交叉渐变切换。
3. **`MotionMapper` 运动学与安全**  
   - S 曲线速度与加速度限幅（静音运行）  
   - 软限位硬钳位：Yaw `[-60°, +60°]`、Pitch `[-10°, +22°]`  
   - 堵转保护：持续过流（`≥ 650 mA`）且误差未收敛超 `0.8 s` 即卸力冷却  
   - 双向力交互：检测手柄拖拽或编码器外力偏差（`> 2.8°`）并配合电流判据瞬时降扭至 `12%` 顺从跟手保护齿轮，松手后停留 `0.55 s` 再缓慢回看用户。
4. **`HaloLightMapper` 与 450 mA 强制软件预算限流器**  
   底部 16 颗向下发光 SMD RGB LED 按 360° 方向性权重渲染呼吸光晕。每帧必经 `enforce_power_budget()`，按最坏单通道 `20 mA` + 驱动芯片静态电流 `16 mA` 计算总功耗；若超 `450 mA`，使用向下取整比例缩放 `floor(c * scale)`，数学上保证估算总电流恒 `≤ 450 mA`。
5. **`SoundMapper` 拟声合成**  
   纯代码 `22.05 kHz` 单声道 16-bit PCM 合成（FM/泛音/滤波白噪），零外部音频文件依赖、零堆分配，支持呼噜、咕叽、问候、打哈欠、眩晕、惊慌、舒缓、困惑、气泡爆破、水花、灵光、口哨、翻页、星光等拟声。

## 5. `TelemetryBridge`（可选 UE5 数字孪生出口）

默认关闭。开启后通过本地 UDP（默认 `127.0.0.1:9876`）以 `30 Hz` 广播 `PetSnapshot` JSON 包（不含动态堆分配，由 `format_snapshot_json()` 输出）。

## 6. ESP32-S3 架构映射（Route A）

```text
Core 0 (实时 IO)                              Core 1 (逻辑与媒体)
ICM-42688-P / BH1750 / VL53L5CX / 触控 ─SPSC─▶ PetEngine::tick()
UART 串行总线舵机 (Pitch + Yaw)        ◀─SPSC─ MotionOutput -> ServoCommand
                                               render() -> QSPI 40 MHz 脏矩形刷屏 (466×466)
                                               update_lights() -> RMT (16 LED, ≤450mA)
                                               fill_audio_pcm() -> I2S 20mm 喇叭
```
