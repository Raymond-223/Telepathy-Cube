#pragma once

#include <array>

#include "pet/activity.h"
#include "pet/types.h"

namespace pet {

IActivity* get_activity_star_catch();
IActivity* get_activity_sculpt();
IActivity* get_activity_plant();
IActivity* get_activity_read();
IActivity* get_activity_paint();
IActivity* get_activity_fish();
IActivity* get_activity_bubbles();
IActivity* get_activity_daydream();
IActivity* get_activity_nap();

inline std::array<IActivity*, static_cast<std::size_t>(ActivityId::Count)> create_activity_table() {
    return {
        get_activity_star_catch(),
        get_activity_sculpt(),
        get_activity_plant(),
        get_activity_read(),
        get_activity_paint(),
        get_activity_fish(),
        get_activity_bubbles(),
        get_activity_daydream(),
        get_activity_nap()
    };
}

}  // namespace pet
