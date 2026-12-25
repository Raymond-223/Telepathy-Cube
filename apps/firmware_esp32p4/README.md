# Telepathy-Cube v3.0 — ESP32-P4 双核固件工程骨架

> **状态说明（诚实声明）**：本目录为基于 ESP-IDF v5.3+ 的双核任务与硬件抽象骨架（尚未在实体 ESP32-P4 主板上烧录联调）。采购齐备样机后，按下方硬件接口表填充 `hal_esp32p4.cpp` 驱动即可直接链接 `libs/pet_core` 运行。

## 双核职责划分（无锁 SPSC 队列解耦）

- **Core 0（实时感知 + 串行总线舵机）**
  - `100 Hz` 采集：ICM-42688-P（SPI/I2C）、BH1750 环境光、穿壳毫米波存在雷达（UART，兼容离线微摄）、顶壳电容触控覆铜片
  - `100 Hz` 舵机总线轮询：单路 UART 串联 Pitch（颈部 `-10°~+25°`）+ Yaw（底座 `±60°`），回读编码器角度/电流/温度
  - 将 `hal::SensorFrame` 推入 `sensor_queue_`（无锁 SPSC）；从 `servo_queue_` 取出 `hal::ServoCommand` 下发
- **Core 1（具身引擎 + PPA 渲染 + Halo 光晕 + 拟声）**
  - 周期运行 `pet_core::PetEngine::tick()` / `render()` / `update_motion()` / `update_lights()`
  - 帧缓冲通过 **ESP32-P4 PPA / DMA2D** 异步刷新 `480×480` RGB565 方屏（脏矩形增量刷新）
  - 通过 **RMT** 驱动底部环形副板 16 颗向下发光 SMD RGB LED（强制经过 `450 mA` 软件预算限流器）
  - 通过 **I2S** 功放输出 `22.05 kHz` 16-bit 单声道拟声萌音（20 mm 微型腔体喇叭）

## 后续构建步骤（待装好 ESP-IDF 工具链与样板）

```bash
idf.py set-target esp32p4
idf.py build
idf.py -p COMx flash monitor
```
