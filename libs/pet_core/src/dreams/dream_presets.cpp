#include "pet/dream_composer.h"

namespace pet {

namespace {

// 10 poetic nocturnal DreamPresets matching bottom halo nightlight tones
const std::array<DreamPreset, static_cast<std::size_t>(DreamId::Count)> kPresets = {{
    // 0. 星空 (StarrySky)
    {DreamId::StarrySky,
     {6, 10, 28}, {18, 28, 66},
     {14, 18, 42}, {10, 12, 26},
     {142, 168, 255}, {255, 236, 184}, {4, 6, 16},
     {112, 128, 255},
     24.0f, 0.014f, 0.10f, 18.0f, 0.022f, 0.18f, 0.18f, 8.0f, -6.0f, 0.45f, true, false},

    // 1. 旷野 (Wilderness)
    {DreamId::Wilderness,
     {20, 18, 36}, {82, 46, 36},
     {42, 28, 28}, {22, 16, 18},
     {255, 178, 96}, {255, 214, 122}, {14, 8, 8},
     {255, 166, 84},
     32.0f, 0.011f, 0.14f, 26.0f, 0.019f, 0.28f, 0.08f, 14.0f, -8.0f, 0.42f, true, false},

    // 2. 云海 (CloudSea)
    {DreamId::CloudSea,
     {28, 38, 72}, {132, 92, 108},
     {196, 166, 178}, {122, 108, 138},
     {255, 218, 186}, {255, 240, 224}, {18, 14, 30},
     {196, 152, 212},
     28.0f, 0.017f, 0.22f, 24.0f, 0.026f, 0.36f, 0.22f, 18.0f, -4.0f, 0.38f, true, false},

    // 3. 极光 (Aurora)
    {DreamId::Aurora,
     {4, 18, 26}, {12, 42, 48},
     {10, 28, 34}, {6, 16, 22},
     {76, 244, 186}, {168, 255, 228}, {2, 10, 14},
     {72, 228, 178},
     22.0f, 0.013f, 0.12f, 16.0f, 0.025f, 0.22f, 0.88f, 6.0f, -10.0f, 0.44f, true, false},

    // 4. 深海 (DeepSea)
    {DreamId::DeepSea,
     {4, 18, 42}, {12, 58, 92},
     {8, 36, 62}, {4, 20, 38},
     {68, 212, 232}, {166, 242, 255}, {2, 10, 22},
     {64, 188, 242},
     20.0f, 0.016f, 0.28f, 16.0f, 0.028f, 0.45f, 0.35f, 4.0f, -24.0f, 0.50f, true, false},

    // 5. 森林 (Forest)
    {DreamId::Forest,
     {8, 22, 20}, {22, 52, 38},
     {14, 34, 26}, {8, 20, 16},
     {168, 224, 118}, {228, 255, 148}, {4, 12, 8},
     {114, 208, 132},
     34.0f, 0.024f, 0.10f, 28.0f, 0.038f, 0.18f, 0.16f, 8.0f, -12.0f, 0.48f, true, false},

    // 6. 雨夜 (RainyNight)
    {DreamId::RainyNight,
     {10, 14, 24}, {26, 36, 56},
     {16, 22, 36}, {10, 14, 22},
     {255, 192, 112}, {178, 206, 236}, {6, 8, 16},
     {96, 138, 204},
     16.0f, 0.012f, 0.08f, 14.0f, 0.020f, 0.14f, 0.10f, -38.0f, 195.0f, 0.54f, false, true},

    // 7. 花海 (FlowerField)
    {DreamId::FlowerField,
     {32, 22, 48}, {118, 72, 102},
     {76, 46, 78}, {48, 28, 52},
     {255, 178, 196}, {255, 204, 222}, {18, 10, 26},
     {224, 128, 186},
     26.0f, 0.015f, 0.16f, 20.0f, 0.027f, 0.30f, 0.20f, 16.0f, 12.0f, 0.40f, true, false},

    // 8. 浮空岛 (FloatingIsland)
    {DreamId::FloatingIsland,
     {16, 28, 58}, {116, 98, 118},
     {52, 58, 92}, {32, 34, 58},
     {255, 212, 138}, {255, 232, 168}, {8, 12, 28},
     {168, 186, 255},
     18.0f, 0.019f, 0.15f, 30.0f, 0.012f, 0.22f, 0.32f, 6.0f, -18.0f, 0.42f, true, false},

    // 9. 幻境 (Mirage)
    {DreamId::Mirage,
     {24, 12, 46}, {92, 42, 86},
     {58, 32, 88}, {32, 18, 54},
     {255, 196, 108}, {214, 178, 255}, {12, 6, 24},
     {198, 118, 255},
     28.0f, 0.021f, 0.32f, 22.0f, 0.032f, 0.48f, 0.68f, 12.0f, -14.0f, 0.44f, true, false},
}};

}  // namespace

const std::array<DreamPreset, static_cast<std::size_t>(DreamId::Count)>& dream_presets() {
    return kPresets;
}

const DreamPreset& get_dream_preset(DreamId id) {
    const std::size_t idx = static_cast<std::size_t>(id);
    if (idx < kPresets.size()) return kPresets[idx];
    return kPresets[0];
}

}  // namespace pet
