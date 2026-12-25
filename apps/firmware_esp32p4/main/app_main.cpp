#include "hal_esp32p4.h"
#include "pet/engine.h"
#include "spsc_queue.h"

#ifdef ESP_PLATFORM
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

namespace {

fw::SpscQueue<hal::SensorFrame, 16> g_sensor_queue;
fw::SpscQueue<hal::ServoCommand, 16> g_servo_queue;
pet::PetEngine g_engine;
fw::BoardHal g_board;

[[maybe_unused]] void core0_sensor_servo_task(void* arg) {
    (void)arg;
#ifdef ESP_PLATFORM
    TickType_t last_wake = xTaskGetTickCount();
    const TickType_t period = pdMS_TO_TICKS(10);  // 100 Hz
    for (;;) {
        if (g_board.sensors) {
            hal::SensorFrame frame = g_board.sensors->poll();
            if (g_board.bus_servo) {
                frame.servo = g_board.bus_servo->read_feedback();
            }
            (void)g_sensor_queue.push(frame);
        }

        hal::ServoCommand cmd{};
        while (g_servo_queue.pop(cmd)) {
            if (g_board.bus_servo) {
                g_board.bus_servo->write_command(cmd);
            }
        }
        vTaskDelayUntil(&last_wake, period);
    }
#endif
}

[[maybe_unused]] void core1_pet_render_task(void* arg) {
    (void)arg;
#ifdef ESP_PLATFORM
    constexpr uint32_t kFrameMs = 16;  // ~60 Hz
    int16_t audio_chunk[368]{};
    hal::SensorFrame latest{};
    uint64_t last_us = g_board.clock ? g_board.clock->now_us() : 0;

    for (;;) {
        hal::SensorFrame popped{};
        while (g_sensor_queue.pop(popped)) {
            latest = popped;
        }

        const uint64_t now_us = g_board.clock ? g_board.clock->now_us() : (last_us + kFrameMs * 1000u);
        const float dt = static_cast<float>(now_us - last_us) * 1.0e-6f;
        last_us = now_us;

        g_engine.tick(latest, dt);
        (void)g_servo_queue.push(g_engine.motion_output().servo_cmd);

        g_engine.render();
        if (g_board.display) {
            const hal::Rect dirty = g_engine.consume_dirty_rect();
            if (!dirty.empty()) {
                g_board.display->flush(g_engine.framebuffer(), dirty);
            }
        }

        if (g_board.led_ring) {
            const auto& hf = g_engine.halo_frame();
            g_board.led_ring->show(hf.pixels.data(), hf.pixels.size());
        }

        if (g_board.audio_out) {
            const std::size_t n = g_engine.fill_audio_pcm(audio_chunk, 368);
            g_board.audio_out->write_pcm_s16(audio_chunk, n);
        }

        vTaskDelay(pdMS_TO_TICKS(kFrameMs));
    }
#endif
}

}  // namespace

extern "C" void app_main(void) {
#ifdef ESP_PLATFORM
    // NOTE: EVT hardware bring-up pending; board HAL bindings return false until drivers are wired.
    if (!fw::init_board_hal(g_board)) {
        ESP_LOGW("telepathy", "ESP32-P4 Board HAL skeleton active (hardware not yet populated).");
        return;
    }

    xTaskCreatePinnedToCore(core0_sensor_servo_task, "tc_io", 6144, nullptr, 6, nullptr, 0);
    xTaskCreatePinnedToCore(core1_pet_render_task, "tc_core", 16384, nullptr, 5, nullptr, 1);
#endif
}
