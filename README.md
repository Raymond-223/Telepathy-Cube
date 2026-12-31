# Telepathy-Cube（灵犀魔方）

极简具身智能桌面伴侣：**哑光炭灰圆角机身 · 上静下动 2 轴微底座 · 底部 Halo 桌面光晕 · EVT 工程包 · WebGL2 / 3DGS / Cycles 可视化**

<p align="center">
  <img src="showcases/product_renders/01_hero_studio.jpg" alt="Telepathy-Cube Studio Hero" width="48%" />
  <img src="evt/cad/renders/04_hero_proportion.jpg" alt="Telepathy-Cube Proportion" width="48%" />
</p>
<p align="center">
  <img src="evt/cad/renders/01_cutaway_side.jpg" alt="Internal Cutaway" width="48%" />
  <img src="evt/cad/renders/03_exploded_dfa.jpg" alt="10-Part Exploded DFA" width="48%" />
</p>

> 当前阶段：**EVT 数字闭环完成**（待供应商图纸与 7 天台架打样实测，尚未开钢模）；固件入口 [`apps/firmware_esp32s3/`](apps/firmware_esp32s3/README.md)。

---

## 核心指标（Route A）

| 维度 | 参数 / 实算结果 |
| :--- | :--- |
| **整机包络与质量** | `72×72×58 mm` 头部 + `12.8 mm` 颈 + `Φ82.0×34.0 mm` 底座 · 总高 `120.0 mm` · `430.0 g`（纯平 `4 mm` 304 SS 底板 `162.5 g`） |
| **静稳性与防倾覆** | 连续发泡芯硅胶底环（`R=37.0..40.8 mm`）：`1.74 N @90 mm` / `1.30 N @120 mm`（`+22°` 最坏质心偏移） |
| **结构与干涉校验** | `10/10` STL 严格水密 · `35/35` 姿态扫掠 & `29/29` 内部刚体配对 `0` 干涉 · `11/11` MP RSS 公差链全 PASS（最小 Cpk `1.67`） |
| **运动与圆屏表现** | Pitch `-10°..+22.0°`（`0.0%` 削顶）· `1.75"` `466×466` 圆屏 · `SPI2 40 MHz`（大眼脏矩形 `60 fps` / 梦境 `30 fps`） |
| **光学 ToF 封装** | `VL53L5CX` `14.0×6.2×1.0 mm` 窄条子板贴靠盖板基准 + 双腔 `Poron` 隔光垫 · `C2A` MP Cpk `2.59` |
| **供电与跨轴线束** | `1.2 m 20AWG` + `TPS259531` eFuse + `26AWG` + `JST-PH` → `V_5V_HEAD = 4.546 V` · `min_R = 7.21 mm ≥ 6.0 mm` |
| **BOM 估算（34 行）** | 未税 / 含 13% 税：**EVT** `¥1,607 / ¥1,816` · **MP 1k** `¥761 / ¥860` · **MP 10k** `¥451 / ¥509` · 开模 NRE `¥205k–460k` |

---

## 实景 3DGS 数字孪生（InteriorGS）

<p align="center">
  <img src="showcases/interior_showcase/previews/01_living_day.jpg" alt="3DGS Living Room Day" width="48%" />
  <img src="showcases/interior_showcase/previews/02_exploded_38parts.jpg" alt="3DGS 38-Part Exploded" width="48%" />
</p>
<p align="center">
  <img src="showcases/interior_showcase/previews/03_living_night.jpg" alt="3DGS Living Room Night" width="48%" />
  <img src="showcases/interior_showcase/previews/04_dollhouse_semantic.jpg" alt="3DGS Dollhouse Semantic" width="48%" />
</p>

> 实景场景来自 `spatialverse/InteriorGS`（`0750_840887`），本地 1:1 置入 38 件 CAD PBR 模型（`60 FPS` 日景 / `46 FPS` 夜景 / `58 FPS` 去顶鸟瞰）。运行说明见 [`showcases/interior_showcase/`](showcases/interior_showcase/README.md)。

---

## 视觉与实景展示

<p align="center">
  <img src="showcases/photoreal_showcase/telepathy_cube_demo.gif" alt="Telepathy-Cube Cycles Wake-Up Demo" width="76%" />
</p>
<p align="center">
  <img src="showcases/photoreal_showcase/cycles/cycles_01_study_window_day.jpg" alt="Cycles Day Study" width="32%" />
  <img src="showcases/photoreal_showcase/cycles/cycles_02_desk_macro_dof.jpg" alt="Cycles Macro DOF" width="32%" />
  <img src="showcases/photoreal_showcase/cycles/cycles_03_night_practical.jpg" alt="Cycles Night Practical" width="32%" />
</p>

- 宣传短片：[`telepathy_cube_cinema.mp4`](showcases/photoreal_showcase/telepathy_cube_cinema.mp4) · 展示页：[`photoreal_showcase/index.html`](showcases/photoreal_showcase/index.html) · 作品集入口：[`showcases/index.html`](showcases/index.html)（已配置 GitHub Pages 工作流 `.github/workflows/pages.yml`）

---

## 目录结构

```text
Telepathy-Cube/
├── evt/                      # EVT 工程包（CAD/STL/渲染、34 行 BOM、公差链、FMEA、审核报告）
├── showcases/
│   ├── product_renders/      # 5 张 Cycles 影棚精修图
│   ├── photoreal_showcase/   # 宣传片 MP4、Cycles 场景图、展示页与渲染脚本
│   ├── twin_studio/          # 8 场景 WebGL2 数字孪生工作站
│   └── interior_showcase/    # 38 件 CAD GLB + InteriorGS 3DGS 实景拆解
├── libs/                     # 共享 C++20 零堆核心 (pet_core) 与 HAL 契约
├── apps/                     # sim_desktop 模拟器源码 / firmware_esp32s3
├── tests/                    # pet_core 单元测试
└── docs/                     # 架构与 DFM 文档
```

---

## 快速开始

**桌面模拟器与单元测试**
```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
ctest --test-dir build --output-on-failure
./build/apps/sim_desktop/sim_desktop
```

**ESP32-S3 固件骨架**（ESP-IDF）
```bash
cd apps/firmware_esp32s3
idf.py set-target esp32s3 && idf.py build
```

**WebGL2 / 3DGS 展示**
- `twin_studio`（`4173`）：`cd showcases/twin_studio && npm install && python server.py --http-port 4173`
- `interior_showcase`（`4176`）：见 [`showcases/interior_showcase/README.md`](showcases/interior_showcase/README.md)

---

## 第三方资产与许可

| 资产 / 依赖 | 来源 | 许可 |
| :--- | :--- | :--- |
| `0750_840887` (`.ply` / `.splat`) | [`spatialverse/InteriorGS`](https://huggingface.co/datasets/spatialverse/InteriorGS) | 研究许可（未随库分发） |
| `Three.js` / `@sparkjsdev/spark` | npm | MIT |
