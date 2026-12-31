# InteriorGS 实景 3DGS 展示 (`interior_showcase`)

基于 `@sparkjsdev/spark@2.4.0` + `three@0.180.0`，将 **Telepathy-Cube**（38 件真实 CAD PBR 模型，1:1 真比例 `12.0 cm`）置入室内 3D 高斯泼溅场景。

## 交互快捷键

| 按键 | 功能 |
| :--- | :--- |
| `1`–`4` | 切换机位：主卧书桌 (`#310`) / 客厅茶几 / 餐厅木桌 / 次卧书桌 |
| `5` | 户型去顶鸟瞰（需 `scene_0750_dollhouse.splat`） |
| `E` | 38 件结构爆炸拆解 |
| `N` | 夜间关灯模式（Spark `recolor` 压暗实景光场） |
| `B` | 语义建图框 |
| `W` / `X` / `S` / `H` | 广角 / 比例切换 / 音效 / 纯净摄影 |

## 本地运行

```powershell
cd showcases/interior_showcase
npm install
# 将获授权的 InteriorGS 0750_840887/3dgs_compressed.ply 放入 assets/scene_0750.ply
python server.py --http-port 4176
```

访问 `http://127.0.0.1:4176/index.html`。若需 `5` 鸟瞰模式，另行剔除 `Z >= 2.22 m` 天花板点云并导出为 `assets/scene_0750_dollhouse.splat`。

## 外部数据说明

`assets/scene_0750.ply` 与 `assets/scene_0750_dollhouse.splat` 来自 [`spatialverse/InteriorGS`](https://huggingface.co/datasets/spatialverse/InteriorGS)（`gated: auto` 研究许可），未随库分发；登录 Hugging Face 同意协议后自行下载即可。
