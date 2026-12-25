# Telepathy-Cube v3.0（灵犀魔方）

> **克制、高级的极简具身智能桌面伴侣**  
> Braun / Apple HomePod 式哑光炭灰美学 · 上静下动 2 轴微底座 · 底部乳白 Halo 桌面光晕 · 纯离线无电池可量产 DFM · 软硬件共享零堆分配 C++20 核心

---

## 一、产品形态与核心特性

| 维度 | v3.0 定型基准 |
| :--- | :--- |
| **整体工业设计** | `8.5 × 8.5 × 8.5 cm` 深炭灰磨砂圆角立方体，正面/侧面/顶面无外露螺丝或多余开孔；整机高 `10.5～11 cm` |
| **2 轴微底座** | 哑光短颈 articulated 关节 + `2.0～2.2 cm` 同色圆柱底座；Yaw `±60°` / Pitch `-10°~+25°`，常态微抬头仰望陪伴用户 |
| **背面供电观感** | 黑色编织 USB-C 线从最底层不动圆盘背面居中平贴桌面引出，转头或抬头时线材纹丝不动 |
| **正面屏幕美学** | 深黑齐平全贴合方形玻璃屏（`2.8～3.4"` `480×480` IPS，极窄等宽黑框）；纯黑/午夜底色浮现暖奶油白/琥珀金 SDF 矢量小生物，**绝无廉价边框、文字、电量条或调试 HUD** |
| **底部 Halo 光晕** | **彻底取消 12 条棱边灯带**；灯光集中在底座底部乳白色磨砂亚克力导光环，向下漫反射到桌面，支持 `450 mA` 强制软件功率限流 |
| **声音与触感** | 内置 `20 mm` 微型腔体喇叭，仅发出轻柔《瓦力》式拟声萌音（呼噜、咕叽、打哈欠、眩晕、惊慌）；**不做语音识别和大模型对话**；顶壳无开孔电容触控摸头 |
| **硬件可量产性** | **2 块刚性 PCB + 2 颗串行总线舵机 + 4 个外壳件、零手工飞线**；纯离线、无锂电池（详见 [HARDWARE_DFM.md](docs/HARDWARE_DFM.md)） |

> 参考内部剖面图已归档至 [`docs/references/v3_hardware_cutaway_ref.jpg`](docs/references/v3_hardware_cutaway_ref.jpg)，旧版 3D 模型已归档至 [`docs/references/legacy_sentient_cube_model.glb`](docs/references/legacy_sentient_cube_model.glb)。

---

## 二、目录结构（单向数据流 + 软硬件共享单一核心）

```text
Telepathy-Cube/
├── CMakeLists.txt                     # 顶层一键构建 pet_core / sim_desktop / tests
├── docs/
│   ├── ARCHITECTURE.md                # 软件架构、状态机、零堆约束与双核方案
│   ├── HARDWARE_DFM.md                # 外观比例、可量产剖面结构、BOM 与线束规范
│   └── references/                    # 归档参考素材与剖面图
├── libs/
│   ├── hal_contract/include/hal/      # 纯虚硬件抽象契约 (blitter/display/bus_servo/led_ring/audio_out/sensor_source/clock)
│   └── pet_core/                      # 零平台依赖、主循环零堆分配的纯 C++20 静态库
│       ├── include/pet/               # types/config/engine/telemetry/blitter_sw/particle_pool/activity/dream_composer/motion_mapper/halo_light_mapper/sound_mapper
│       └── src/
│           ├── engine/                # 5 主状态机、MoodVector、二阶弹簧阻尼物理、冷却彩蛋
│           ├── activities/            # IActivity 插件接口 + 9 个独立活动小文件 (均 < 150 行)
│           ├── dreams/                # 统一 4 层 DreamComposer + 10 种 DreamPreset 数据表
│           ├── gfx/                   # RGB565 软件 IBlitter + SDF 矢量小生物 + 固定 ParticlePool<128>
│           ├── motion/                # MotionMapper (S 曲线限速、软限位、堵转保护、掰头顺从卸力)
│           ├── lighting/              # HaloLightMapper (360° 方向光晕 + 450 mA 强制软件限流器)
│           ├── audio/                 # SoundMapper (零分配《瓦力》拟声 PCM 合成)
│           └── telemetry/             # 零堆分配 PetSnapshot JSON 序列化
├── apps/
│   ├── sim_desktop/                   # SDL2 + OpenGL 3.3 Studio 渲染器 + Dear ImGui (Tab 折叠抽屉) + SDL Audio + UDP TelemetryBridge
│   └── firmware_esp32p4/              # 双核 ESP-IDF 工程骨架 (Core 0 感知+舵机 / Core 1 逻辑+PPA+LED+音频，无锁 SPSC 队列)
├── tests/                             # pet_core 全量单元测试 (含真实 operator new 零堆陷阱验证)
└── scripts/
    └── smoke_verify.py                # 可选 UDP 遥测监听与快照校验脚本
```

---

## 三、构建与运行

### 1. 配置并构建全部目标（`pet_core` + `pet_core_tests` + `sim_desktop`）

```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

> 若网络受限需要离线构建无 SDL2/ImGui 的核心与无头渲染器，可附加 `-DTELEPATHY_SIM_WITH_SDL=OFF`。

### 2. 运行单元测试

```bash
ctest --test-dir build --output-on-failure
```

### 3. 启动桌面模拟器 / 无头渲染自检

```bash
# 交互式观赏模式（按 Tab 键开关调试抽屉）
./build/apps/sim_desktop/sim_desktop

# 无头渲染产品级多角度 PNG 快照
./build/apps/sim_desktop/sim_desktop --snapshot ./captures
```

### 模拟器交互说明
- **默认观赏模式**：极简深色工作室桌面，纯净呈现魔方、短颈 2 轴底座、背面 USB-C 线与桌面 Halo 漫反射光晕。
- **点击魔方顶面**：模拟无开孔电容触控轻拍/持续抚摸（眯眼、抬头蹭手、底部暖光亮起、呼噜声）。
- **拖拽魔方机身**：模拟用手掰头（实时卸力顺从保护齿轮，松手后困惑/撒娇并慢慢回看）。
- **鼠标移动 / 拖拽背景**：模拟靠近对视方向 / 自由旋转观赏相机视角。
- **按 `Tab` 键**：展开/折叠调试抽屉（含事件快捷触发、9 种活动/10 种梦境/全部表情预览、`1x～30x` 时间倍率滑块、实时电流与限流系数、`TelemetryBridge` UDP 30 Hz 开关）。

---

## 四、ESP32-P4 固件状态

`apps/firmware_esp32p4/` 已建立干净的双核 ESP-IDF 工程骨架与无锁 `SpscQueue`，**硬件尚未采购与完成 EVT 贴片联调**，故本仓库不伪造任何实机功耗或硬件测试结论。详见 [`apps/firmware_esp32p4/README.md`](apps/firmware_esp32p4/README.md)。
