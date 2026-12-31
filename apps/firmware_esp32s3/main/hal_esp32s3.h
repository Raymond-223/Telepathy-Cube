#pragma once

#include "hal/audio_out.h"
#include "hal/bus_servo.h"
#include "hal/clock.h"
#include "hal/display.h"
#include "hal/led_ring.h"
#include "hal/sensor_source.h"

namespace fw {

// Hardware-specific bindings for ESP32-S3 Route A Mainboard + Bottom Ring PCB.
// Actual peripheral bring-up waits for physical EVT prototypes (no mocked claims).
struct BoardHal {
    hal::IDisplay* display{nullptr};          // 1.75" 466x466 CO5300 AMOLED over QSPI
    hal::IBusServo* bus_servo{nullptr};       // Single UART daisy-chain: Pitch + Yaw serial bus servos
    hal::ILedRing* led_ring{nullptr};         // 16 downward-facing SMD RGB LEDs via RMT (LED_DATA)
    hal::IAudioOut* audio_out{nullptr};       // I2S amp -> 20mm rear-cavity speaker
    hal::ISensorSource* sensors{nullptr};     // ICM-42688-P + BH1750 + VL53L5CX ToF + top capacitive pad
    hal::IClock* clock{nullptr};              // esp_timer_get_time()
};

bool init_board_hal(BoardHal& hal);

}  // namespace fw
