# Telepathy-Cube · ESP32-S3 固件集成（Route A）

目标平台：`ESP32-S3-WROOM-1-N16R8`（16 MB Flash / 8 MB Octal PSRAM）+ `1.75"` `CO5300` `466×466` 圆形 AMOLED。当前为 ESP-IDF 集成骨架，`hal_esp32s3.cpp` 仍为 fail-closed 桩实现，待驱动接入与台架联调。

## 构建

```sh
idf.py set-target esp32s3
idf.py build
```

## 待接入驱动

- `CO5300` QSPI 显示（PSRAM 帧缓冲，输出时按高字节在前序列化并按圆屏行窗口刷新）
- `STS3032` 串行总线舵机、双判据掰头顺从与休眠断扭/唤醒同步
- `VL53L5CX` / `ICM-42688-P` / `BH1750` / `CAP1203`、RMT Halo 灯环与独立 DMA 调度的 I2S 音频
