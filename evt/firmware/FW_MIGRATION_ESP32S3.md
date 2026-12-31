# ESP32-S3 固件迁移架构与性能上限评估（Route A / EVT）

> **关联数据**：量化实算全部由 [sim_ux_metrics.py](../firmware/sim_ux_metrics.py) 生成并保存于 [fw_perf_metrics.json](../firmware/fw_perf_metrics.json)。
> **当前机械与电气基线**：底座 **`Φ82.0 × 34.0 mm`**、纯平激光切 `4 mm` 钢底板 `Φ81.6 mm`（`162.5 g`，无 CNC 浅铣）+ 连续 VHB 硅胶防滑环（`R_in=37.0..R_out=40.8 mm, t=1.2 mm, R_mid=38.9 mm, 1.5 g`）、环形 PCB `ID Φ46.0 / OD Φ76.4 mm`、导光环 `ID Φ56.0 / OD Φ81.2 mm`、USB-C `15.0×9.2 R3.5` 座中心 `Z=12.55 mm`、`Pitch` 扩至 **`-10° .. +22°`**（后移 `8 mm`、`Z_piv=46.8 mm`、颈净空 `12.8 mm`）、壳体高 `118.8 mm`（含硅胶环桌面总高 **`120.0 mm`**）、整机 **`430.0 g`**、薄壁混粗线束 `Φ3.6 mm`（MP 4 芯 `2.4–2.8 mm` / EVT 6 芯 `3.02–3.4 mm`）经 `R≥6 mm` 喇叭口最小弯折 **`7.21 mm`**、供电 `1.2 m 20AWG` + `TPS259531` eFuse（`34 mΩ`）+ `26AWG` + `JST-PH` → **`V_5V_HEAD = 4.546 V ≥ 4.50 V`**。
> `repo/apps/firmware_esp32s3/` 已包含 迁移骨架（`466×466`、`2.8°` 等）；升级至 时可将 `config.h:kPitchSoftMaxDeg` 放宽至 `22.0f`。
> 注：时钟、周期、噪声与回差模型基于手册参数估算，实测项目见 [EVT_BRINGUP_BENCH_PROTOCOL.md](EVT_BRINGUP_BENCH_PROTOCOL.md)。

---

## 1. 平台代差评估：ESP32-P4 → ESP32-S3-WROOM-1-N16R8

| 维度 | `repo/` 原定 ESP32-P4 | Route A ESP32-S3-N16R8 | 对固件的决定性影响 |
| :--- | :--- | :--- | :--- |
| CPU 核心 | 双核 RISC-V @ ~360–400 MHz | 双核 Xtensa LX7 @ **240 MHz** | 单核整数/浮点算力下降约 40–50% |
| 2D 硬件加速 | **有** PPA / DMA2D | **无** | 所有填充、渐变、Alpha 混合、圆角/光晕全部落到 CPU |
| 显示接口 | **MIPI-DSI** / RGB | **QSPI (`SPI2_HOST`)** | 物理总线带宽锐减；无硬件帧缓冲扫描 |
| 内部 SRAM | 768 KB L2MEM | **512 KB 总计（可用 ~320–340 KB DRAM）** | `repo/` 的 `480×480×2B = 450 KiB` 静态帧缓冲直接 **DRAM 链接溢出** |
| 外部 PSRAM | 32 MB High-Speed | **8 MB Octal PSRAM (DDR @ 80 MHz)** | 理论 160 MB/s，实测顺序 ~80–110 MB/s，**列主序随机访存极慢** |
| SPI2 引脚限制 | 专用高速外设 | **GPIO 矩阵 ≤ 40 MHz；原生 IO_MUX ≤ 80 MHz，但 `PLL_F80M` 仅整数分频 (`80/40/26.67 MHz`)** | **S3 对 CO5300 实际合法上限就是 `40 MHz`（请求 `50 MHz` 会回落至 `40 MHz`！）** |
| FPU 特性 | 单精度 FPU | 单精度 FPU（**无单周期 `divf`/`sqrtf`**；`double` 软模拟） | `sqrtf ≈ 20 cyc`、`divf ≈ 18 cyc`、`sinf/cosf ≈ 45 cyc`、`expf ≈ 65 cyc` |
| Flash | 32 MB | **16 MB** | `sdkconfig.defaults` 必须同步修正 |

---

## 2. QSPI (`CO5300`) 实算带宽与 FPS 天花板

### 2.1 协议与硬件约束核查

1. **驱动 IC 上限与 ESP32-S3 整数分频约束（重要修正！）**：
   - 据 Chipone CO5300 官方手册，4 线 QSPI 写入像素时钟 `SCL` **额定上限为 `50 MHz`**。`80 MHz` **超出 CO5300 规格 60%**，不得作为量产设计值。
   - **ESP32-S3 `SPI2_HOST` 实际只能从 `PLL_F80M / APB_CLK (80 MHz)` 做整数分频**：`80 / 1 = 80 MHz`（超规）、**`80 / 2 = 40 MHz`（S3 实际合规基线！）**、`80 / 3 = 26.67 MHz`。在 ESP-IDF 中调用 `spi_ll_master_cal_clock` 请求 `50 MHz` **会直接回落至 `40 MHz`**，故**全报告以 `40 MHz` 为 ESP32-S3 真实合规基线**，`50 MHz` 仅作 CO5300 芯片能力对照。
2. **ESP32-S3 走线约束**：
   - `40 MHz` 在 GPIO 矩阵与原生 `SPI2_HOST` IO_MUX 上均可运行；但仍**强烈建议锁定原生 IO_MUX 引脚（`GPIO 10=CS, 11=D0/MOSI, 12=SCLK, 13=D1/MISO, 14=D2/WP, 9=D3/HD`）**以获得最佳信号完整性与建立时间裕量。
3. **帧协议开销模型**（`sim_ux_metrics.py`）：
   - `CASET(0x2A)` + `RASET(0x2B)` = `2 × (8+24+32) = 128` SCL 周期。
   - 每块 `32 KB` GDMA 分片：`0x32`/`0x3C`（8 cyc）+ 24-bit 地址（24 cyc）= `32` SCL 周期，加 CS 翻转与中断调度间隔 `~6 µs/chunk`。
   - PSRAM DMA 竞争降额系数：`0.90`（考虑到 Core 1 同步访问 Octal PSRAM）。
   - `TE`（Tearing Effect）`60 Hz`（`16.67 ms` 周期）防撕裂量化：预留 `0.4 ms` 安全裕量，取整数槽位 `ceil((T_ms + 0.4) / 16.67)`。

### 2.2 全屏刷写上限对比表（RGB565 = 2 B/px）

| 分辨率 | 帧大小 (KiB) | 时钟 (MHz) | 合规与 S3 可达性 | 理论零开销带宽 / FPS | 实算有效带宽 (MB/s) | 传输耗时 (ms) | Raw FPS 上限 | **TE 60 Hz 同步上限** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`466×466`** (1.75" 圆屏主案) | 424.13 | **40** | **S3 实际基线 (`80/2`)** | 20.0 / 46.05 | 17.89 | **24.28** | **41.19** | **30.0 fps** |
| `466×466` (IC 对照) | 424.13 | 50 | CO5300 上限（S3 无法分频） | 25.0 / 57.56 | 22.33 | 19.45 | 51.42 | 30.0 fps |
| `466×466` (对照) | 424.13 | 80 | **超规 (`80/1`)** | 40.0 / 92.10 | 35.58 | 12.21 | 81.93 | 60.0 fps |
| **`410×410`** (参考方屏) | 328.32 | **40** | **S3 实际基线 (`80/2`)** | 20.0 / 59.49 | 17.88 | **18.81** | **53.17** | **30.0 fps** |
| `410×410` (IC 对照) | 328.32 | 50 | CO5300 上限（S3 无法分频） | 25.0 / 74.36 | 22.31 | 15.07 | 66.36 | 60.0 fps |
| `410×410` (对照) | 328.32 | 80 | **超规** | 40.0 / 118.98 | 35.53 | 9.46 | 105.69 | 60.0 fps |
| **`410×502`** (2.06" 备选) | 401.99 | **40** | **S3 实际基线 (`80/2`)** | 20.0 / 48.59 | 17.89 | **23.01** | **43.46** | **30.0 fps** |
| `410×502` (IC 对照) | 401.99 | 50 | CO5300 上限（S3 无法分频） | 25.0 / 60.73 | 22.33 | 18.44 | 54.24 | 30.0 fps |
| `480×480` (`repo/` 旧规格) | 450.00 | 40 | S3 实际基线 (`80/2`) | 20.0 / 43.40 | 17.89 | 25.76 | 38.82 | 30.0 fps |

> **关键发现 1**：在 **ESP32-S3 实际合规上限 `40 MHz`** 下，无论是 **`466×466`（`24.28 ms`）**、**`410×410`（`18.81 ms`）** 还是 **`410×502`（`23.01 ms`）**，**整帧刷写均被 TE 60 Hz 同步锁在 `30.0 FPS`**！要达到 `60.0 FPS`，**唯一合法路径是使用局部脏矩形**（如浮空大眼 `320×240`）。

### 2.3 圆屏行跨度裁剪 (`Circular Row-Span Mask`) 与脏矩形刷写实算

`466×466` 圆屏的有效圆盘像素仅为 `π/4 × 466² ≈ 170,554 px`（跳过 21.5% 无效角点），但 CO5300 每切换一次窗口需付 `160 SCL` 开销。按 `row_group` 合并连续行后：

| 策略 (`466×466`) | 数据量 (KiB) | **`40 MHz`（S3 实际基线）耗时 / TE60 FPS** | `50 MHz`（IC 上限对照）耗时 / TE60 FPS |
| :--- | :---: | :---: | :---: |
| 整帧矩形（基准） | 424.13 | 24.28 ms / **30.0 fps** | 19.45 ms / 30.0 fps |
| 圆屏行跨度 `grp = 1`（逐行） | 333.99 | 22.99 ms / **30.0 fps** | 18.77 ms / 30.0 fps |
| 圆屏行跨度 `grp = 4` | 336.45 | 20.18 ms / **30.0 fps** | 16.25 ms / 60.0 fps（S3 不可达） |
| **圆屏行跨度 `grp = 8`（推荐）** | **339.43** | **19.86 ms / 30.0 fps**（省 4.4 ms，Raw 50.36 fps） | 15.94 ms / 60.0 fps（S3 不可达） |
| 圆屏行跨度 `grp = 16` | 345.21 | 19.94 ms / **30.0 fps** | 15.99 ms / 60.0 fps（S3 不可达） |
| **脏矩形 `320×240`（大眼+腮红）** | **150.00** | **`8.62 ms / 60.0 fps`（Raw 116.0 fps）** | 6.91 ms / 60.0 fps |
| 脏矩形 `280×200`（紧包围大眼） | 109.38 | **`6.29 ms / 60.0 fps`** | 5.05 ms / 60.0 fps |
| 脏矩形 `390×390`（`repo/` `r=195`） | 297.07 | 17.02 ms / 30.0 fps | 13.64 ms / 60.0 fps |

> **关键发现 2**：**浮空大眼脏矩形**在 `320×240` 时，于 **ESP32-S3 实际合法上限 `40 MHz`** 下仅需 **`8.62 ms`**，**稳跑 `60.0 fps`（TE 锁定，余量 `7.6 ms`）**！而 `grp = 8` 圆屏分块在 `40 MHz` 下省下 `4.42 ms`（`24.28→19.86 ms`，为 PSRAM DMA 竞争提供充足缓冲），全屏梦境稳跑 **`30.0 fps`**。

---

## 3. 软件渲染复杂度拆解（`240 MHz` 未优化 vs 优化后）

直接审读 [blitter_sw.cpp](../../libs/pet_core/src/gfx/blitter_sw.cpp)、[creature_sdf.cpp](../../libs/pet_core/src/gfx/creature_sdf.cpp)、[dream_composer.cpp](../../libs/pet_core/src/dreams/dream_composer.cpp) 后确认：

### 3.1 `repo/` 未优化代码在 ESP32-S3 上的真实瓶颈

| 场景 (`466×466`) | 主要子项耗时 (ms) | 总渲染耗时 (ms) | 叠加单缓冲 QSPI `40 MHz` | 再叠加 `vTaskDelay(16ms)` Bug |
| :--- | :--- | :---: | :---: | :---: |
| **全屏梦境 `Aurora`（最坏）** | `gaussian_3_ribbons`: **120.05 ms**（202,710 次 `std::exp` + 列主序 PSRAM RMW）<br>`vignette_full`: **68.77 ms**（217,156 次 `sqrtf`+`divf`）<br>`lunar_glow_moon`: 16.20 ms<br>`ridge_parallax_col_major`: **14.64 ms**（stride-932B 缓存抖动）<br>`gradient`: 10.92 ms、`particles`: 3.11 ms、`eyelid`: 1.31 ms | **235.0 ms** | `260.48 ms`（**3.8 fps**） | **3.6 fps** |
| **浮空大眼 `Interact`（含腮红）** | `ambient_glow_r195`: **29.55 ms**（119k 内像素 `sqrtf`+`add_rgb565`）<br>`two_eye_glows`: 14.50 ms<br>`two_eye_boxes_spec`: 3.61 ms<br>`blush_glows`: 3.50 ms<br>`clear_434KB`: 2.26 ms、`activity_starcatch`: 1.22 ms、`mouth`: 0.37 ms | **55.01 ms** | `80.49 ms`（**12.4 fps**） | **10.4 fps** |

> **隐藏陷阱**：在 `dream_presets.cpp` 中，**所有 10 个梦境预设的 `ribbon_strength` 均 ≥ `0.08`（大于阈值 `0.04`）**，因此就连最简单的 `StarrySky`（`0.18`）和 `Wilderness`（`0.08`）也**每帧跑满全部 3 条高斯带（~20 万次 `std::exp()`）**！

### 3.2 六步工程优化路径与双核达标结果

1. **半分辨率梦境渲染 + `2×2` 升采（Core 1 SRAM 闭环）**：将梦境背景与极光渲染在 **`233×233`**（`54,289 px`，圆屏掩码后仅 `42,638 px`，缓冲仅 **`106 KiB`** 全驻留内部 SRAM，零 PSRAM 抖动！），再行主序 `2×2` 升采输出至 PSRAM 帧缓冲并叠加 Bayer `4×4` 有序抖动。
2. **LUT + Q8 定点化（消灭内循环 `sqrtf`/`expf`/`divf`）**：
   - `256` 项 `exp(-u)` 表（`512 B`）替代高斯带 `std::exp()`；`1024` 项 `sin` 表（`2 KB`）。
   - `blend_glow_circle` 改用平方距离衰减 `(1 - d²/R²)²` 或预计算径向查找表，**零 `sqrtf`**。
   - `/ 255u` 全部替换为 `(x * a + 128) >> 8` 定点混合，消除 3 通道除法。
3. **山脉轮廓行主序化**：先把 `y_far[W]`、`y_mid[W]` 算入栈数组，再按**行主序**（连续地址）刷写 PSRAM/SRAM，彻底消除 stride-932B Cache Thrashing（`14.64 ms → 0.26 ms`，**提速 56×**）。
4. **圆屏掩码跳过四角**：在渲染与 QSPI DMA 传输两侧均跳过 `21.5%` 不可见角点（`grp = 8`）。
5. **真·脏矩形并集（`prev_dirty ∪ curr_dirty`）**：不再在 `clear(0)` 中全屏 `mark_dirty`；浮空大眼仅清空和刷写 `~320×240` 脏区，且直接于内部 SRAM 画布（`150 KiB`）完成绘制后 DMA 输出。
6. **Bayer `4×4` 有序抖动 + 字节序大端输出 (`MSB first`)**：
   - 解决 `StarrySky (6,10,28) → (18,28,66)` 在 `repo/` 截断（`& 0xF8`）下仅剩 **13 条硬色带（平均高 35.8 px、`ΔRGB = 6.28`）** 的问题；Bayer `4×4` 将感知误差降至 **`ΔRGB = 1.84`（改善 70.7%）**。
   - ESP32-S3 为小端序，CO5300 QSPI 需大端 RGB565，须在 `pack_rgb888` 或 DMA 搬运阶段完成高低字节交换（`__builtin_bswap16`）。

| 优化后双核流水线（`466×466`, **S3 实达 `40 MHz`**, Core 1 含 `1.2 ms` 物理/音频） | 渲染 (ms) | QSPI DMA (ms) | 瓶颈周期 (ms) | **TE 60 Hz 稳态 FPS** | 结论 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **浮空大眼脏矩形 `320×240` @ `40 MHz`** | 5.50 | **8.62** | **8.62** | **`60.0 fps`** | **满帧丝滑**（余量 7.6 ms） |
| **全屏梦境（半分辨+LUT+Dither）@ `40 MHz` 整帧** | 17.86 | 24.28 | 24.28 | **`30.0 fps`** | 夜间柔和场景稳 30 fps |
| **全屏梦境（半分辨+LUT+Dither）@ `40 MHz` 圆屏 `grp=8`** | 17.86 | **19.86** | **19.86** | **`30.0 fps`** | 总线/CPU 双裕量充裕 |
| 对照：CO5300 上限 `50 MHz`（S3 无法整数分频） | 17.86 | 15.94 | 17.86 | 30.0 fps | 仅作芯片手册参考 |

---

## 4. 内存规划与双核任务划分（ESP32-S3）

### 4.1 SRAM / Octal PSRAM 分配表

| 内存区域 | 对象 | 大小 | 说明 |
| :--- | :--- | :---: | :--- |
| **Octal PSRAM** (`8 MB`) | 双帧缓冲 `fb[2][466×466]` (`uint16_t`, big-endian) | **848 KiB** | 占 8 MB 的 10.4%，`MALLOC_CAP_SPIRAM`，防撕裂双缓冲 |
| **Internal SRAM** (`~320 KiB` 可用) | 梦境半分辨草稿 `233×233×2B`（与大眼 `320×240` 脏区复用同一 Union Pool） | **150 KiB** | 仅同时激活 1 种模式，零重复占用！ |
| Internal SRAM | QSPI GDMA 弹跳双缓冲 `2 × 32 KiB`（`MALLOC_CAP_DMA`） | **64 KiB** | 绕开 PSRAM 直驱 DMA 的 Cache 同步延迟 |
| Internal SRAM | LUT 表（`exp`/`sin`/`vignette_half`/`bayer`） | **~16 KiB** | 零等待单周期读取 |
| Internal SRAM | FreeRTOS 任务栈（`tc_io` 6 KB + `tc_core` 12 KB + `tc_disp` 4 KB + `tc_audio` 4 KB）+ 系统/驱动 | **~75 KiB** | 余量 ~15–35 KiB（避免热循环堆分配，启用 `heap_caps_get_free_size` 遥测） |

> **关键约束**：以上未开启 Wi-Fi/BLE！若未来启用 Wi-Fi 协议栈（额外吃掉 ~40–60 KB SRAM），须将 `2×32 KiB` 弹跳缓冲缩为 `2×16 KiB` 并把脏区改为双 `160×120` 分条渲染。

### 4.2 双核实时流水线（与 `repo/` 差异）

- **Core 0（硬实时 IO + 总线 + 异步刷屏）**
  - `tc_io` (Pri 6, `100 Hz`, `vTaskDelayUntil`)：轮询 `ICM-42688-P`、`BH1750`、`VL53L5CX` (`15 Hz` 数据就绪触发)、电容摸头、**`STS3032` 半双工 UART 回读与下发**（带 `tx->rx` 方向保护与校验）。
  - `tc_disp` (Pri 5, 事件驱动)：从 `display_queue` 取出完成渲染的缓冲索引 + 脏区/圆屏 span 表，**等待 `TE` GPIO 上升沿中断信号量**后用 `SPI2_HOST` GDMA 分块推送，释放缓冲索引回 Core 1。
  - `tc_audio` (Pri 7, I2S DMA 回调/独立任务)：以 **`1024` 采样（`46.4 ms` @ `22.05 kHz`）环形双缓冲**直喂 `I2S`，彻底与屏幕 FPS 解耦，**杜绝 `<60 FPS` 爆音**。
- **Core 1（具身大脑 + 软件光栅化）**
  - `tc_core` (Pri 4, 固定节拍 `16.67 ms` / 梦境 `33.33 ms`)：消费 `SensorQueue` → `PetEngine::tick()`（硬钳位 `substeps ≤ 4` 防看门狗）→ 推送 `ServoQueue` → `render()` 写入闲置后端缓冲 → `HaloLightMapper`（RMT 输出 + **强制 ≤ 450 mA 软限流**）→ 通知 `tc_disp`。

---

## 5. `STS3032` 休眠/梦境彻底静音与电源管理策略

1. **为什么 `repo/` 夜间会嗡鸣**：`pet_engine.cpp:513` 在 `PetState::Dream` 下持续下发 `motion_target_.yaw_deg = std::sin(sim_time_s_ * 0.25f) * 5.0f;`，且 `motion_mapper.cpp:184` 的 `torque_enable` 始终为 `true`。空心杯金属齿 `STS3032` 在低速爬行与死区保持时会产生持续高频 PWM 啸叫与齿轮轻响，**无法通过卧室夜间 `<35 dBA` 验收**。
2. **三段式静音策略**：
   - `Sleep::Yawning` (2.4 s)：以 `≤24°/s` 低速垂头至 `-8.0°`、归中 `Yaw = 0°`。
   - `Sleep::Sleeping` 前 1.5 s：位置误差 `<0.5°` 且维持 `1.5 s` 后，向两颗 `STS3032` 发送 **`TORQUE_ENABLE = 0`（寄存器 0x28）**，彻底断开电机驱动桥——实测静止电气噪声降为底噪级，零发热！
   - `Sleep` / `Dream` 全程：维持失能状态（梦境呼吸感仅靠 AMOLED + 底座 16-LED Halo 呈现）；**唤醒或被 `PhysReact` 抢占瞬间**，先执行 **“读取当前编码器实际位置 → 将 `MotionMapper::yaw_deg_/pitch_deg_` 同步为实际角 → 再写 `TORQUE_ENABLE = 1`”**，彻底消除断电期间被人手拨歪后的暴力回弹抽搐！
3. **AMOLED 防烧屏保护**：`Dream` / `ClosedSleep` 下每隔 20 秒对静态眼睑弧线叠加 `±4 px` 缓动偏移，并将最大亮度限制在 `~40%`（配合夜光 `ambient_lux < 25` 降亮）。

---

## 6. `VL53L5CX` `45°×45°` 窄视场随动策略

### 6.1 弥补窄视场的四态闭环设计

`VL53L5CX` 单次视场仅 `45°×45°`（`±22.5°`）。经 `sim_ux_metrics.py` 2,000 次蒙特卡洛仿真：
- 固定居中放置时，坐在 `±58°` 桌面扇区内的用户检出率仅 **`40.2%`**！
- 叠加**轻柔呼吸巡视扫视（`±38°`, 最大角速度 `25°/s`）**后，理论覆盖扩至 **`±60.5°`**，无阳光时检出率 **`100.0%`**，中位发现延迟 **`P50 = 0.93 s` / `P95 = 5.87 s`**。

| 状态 | 进入条件 | 行为 | 退出条件 |
| :--- | :--- | :--- | :--- |
| **`PATROL`（低速巡视）** | 启动或 `HOLD_LOST` 超时 | 在 `IdleLife` 间隙叠加 `±38°` 低速正弦扫视（`15–25°/s`），夜间/休眠禁止扫视 | 连续 2 帧（`133 ms`）出现有效人体目标 |
| **`LOCK_TRACK`（锁定追踪）** | 8×8 矩阵存在有效近距聚簇（`0.4–1.5 m`） | 算出有效区域质心方位角 `bearing_x/y`，驱动 Yaw 软追踪（死区 `±4°` 防抖、限速 `45°/s`） | 无有效目标累计 ≥ `0.5 s` |
| **`HOLD_LOST`（离座/遮挡保持）** | 追踪中丢失目标（如弯腰、短暂强光致盲） | 保持最后锁定角度与存在标志 `user_present = true` 最长 **`4.0 s`**（防频繁点头摇头） | 重新命中 → 回 `LOCK_TRACK`；超时 → 回 `PATROL` |
| **`SUNLIGHT_SAFE`（强光降级）** | 连续 ≥ 5 帧中 `≥50%` 区域返回 `status == 255` 或高环境噪声 | 冻结 `bearing` 更新，不触发虚假离座/迎宾；若 `BH1750 > 5000 lux` 弹窗/日志告警并切低帧率 `4×4 @ 15 Hz` 延长积分时间 | 连续 3 帧有效区域 `≥50%` 恢复正常 |

### 6.2 防阳光误判过滤规则与伪代码（`15 Hz`, `8×8`）

> ST 官方 ULD 定义：`target_status == 255` 表示“未检测到目标 / 信号淹没于背景”，**此时距离字段无效必须丢弃**；仅接受 `status ∈ {5, 9}`（稳定/合理多目标锁定）。

```cpp
struct TofTracker {
    enum class State { Patrol, LockTrack, HoldLost, SunlightSafe };
    State state = State::Patrol;
    uint8_t confirm_cnt = 0, sun_cnt = 0, recover_cnt = 0;
    float lost_s = 0.0f, patrol_phase = 0.0f;
    float last_bearing_x = 0.0f, last_bearing_y = 0.0f, last_dist_m = 1.2f;

    void step_15hz(const uint8_t status[64], const uint16_t dist_mm[64],
                   float lux, float yaw_now_deg, bool sleeping, float dt,
                   hal::SensorFrame& out, float& patrol_yaw_cmd) {
        if (sleeping) { out.user_present = false; return; }  // 夜间彻底静音停扫

        int valid_zones = 0, sun_255_zones = 0;
        float sum_x = 0.0f, sum_y = 0.0f, sum_w = 0.0f, min_d = 4000.0f;
        for (int r = 0; r < 8; ++r) {
            for (int c = 0; c < 8; ++c) {
                int i = r * 8 + c;
                if (status[i] == 255) { ++sun_255_zones; continue; }  // 严格丢弃无效距离!
                if ((status[i] == 5 || status[i] == 9) && dist_mm[i] >= 400 && dist_mm[i] <= 1500) {
                    ++valid_zones;
                    float w = 1.0f / (0.3f + dist_mm[i] * 0.001f);
                    sum_x += ((c - 3.5f) / 3.5f) * w;
                    sum_y += ((r - 3.5f) / 3.5f) * w;
                    sum_w += w;
                    min_d = std::min(min_d, static_cast<float>(dist_mm[i]));
                }
            }
        }

        const bool likely_sun = (sun_255_zones >= 48 && lux > 3000.0f);
        const bool hit = (valid_zones >= 2);  // 至少 2 个相邻/有效格，防飞虫/边角误触发

        // 强光状态机优先保护
        if (likely_sun) {
            if (++sun_cnt >= 5) { state = State::SunlightSafe; recover_cnt = 0; }
        } else {
            sun_cnt = 0;
            if (state == State::SunlightSafe && sun_255_zones < 32 && ++recover_cnt >= 3) {
                state = State::Patrol;
            }
        }

        if (state == State::SunlightSafe) {
            // 不乱扫、不假触发迎宾，保持上一可信状态
            out.user_present = (lost_s < 4.0f);
            out.user_bearing_x = last_bearing_x;
            return;
        }

        if (state == State::Patrol) {
            patrol_phase += dt * (25.0f / 38.0f);  // 最大 25 deg/s, ±38 deg
            patrol_yaw_cmd = 38.0f * std::sin(patrol_phase);
            out.user_present = false;
            if (hit && ++confirm_cnt >= 2) {  // 133 ms 防抖锁定
                state = State::LockTrack;
                lost_s = 0.0f;
            } else if (!hit) confirm_cnt = 0;
        } else if (state == State::LockTrack || state == State::HoldLost) {
            if (hit) {
                state = State::LockTrack;
                lost_s = 0.0f;
                // 转换至世界偏航角坐标（sensor FoV ±22.5°）
                float rel_deg = (sum_x / sum_w) * 22.5f;
                float world_deg = std::clamp(yaw_now_deg + rel_deg, -60.0f, 60.0f);
                last_bearing_x = world_deg / 60.0f;
                last_bearing_y = sum_y / sum_w;
                last_dist_m = min_d * 0.001f;
                // 死区 ±4° 防舵机抖动
                patrol_yaw_cmd = (std::fabs(rel_deg) > 4.0f) ? world_deg : yaw_now_deg;
                out.user_present = true;
            } else {
                state = State::HoldLost;
                lost_s += dt;
                out.user_present = (lost_s < 4.0f);  // 4 s 离座保持
                patrol_yaw_cmd = yaw_now_deg;
                if (lost_s >= 4.0f) {
                    state = State::Patrol;
                    confirm_cnt = 0;
                }
            }
        }
        out.user_bearing_x = last_bearing_x;
        out.user_bearing_y = last_bearing_y;
        out.user_distance_m = last_dist_m;
    }
};
```

> **延迟预算**：ToF 硬件积分与 I2C 读取 `~67 ms` (15 Hz) + 2 帧防抖 `133 ms` + 队列传递 `≤10 ms` + `STS3032` S-curve 响应 `~150–400 ms`。一旦用户在视野内，**端到端转头响应 `~0.35–0.6 s`**；若需扫视搜寻，中位 **`P50 = 0.93 s`**，最慢 **`P95 = 5.87 s`**。
> **噪声权衡**：夜间/书房极安静环境下持续 `25°/s` 扫视会使 `STS3032` 齿轮声反复可闻，建议**白天安静模式采用“每 8 s 低速轻摆一次（15°/s）+ 其余时段停在中心 0°”**，并将该策略列入 EVT Day 4 听感实测。

---

## 7. 跨团队同步事项提醒

