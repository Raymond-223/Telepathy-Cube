#include "hal_esp32s3.h"

namespace fw {

bool init_board_hal(BoardHal& hal) {
    // No physical Route A peripheral drivers are bound yet. Fail closed so
    // no motion or output starts on an unvalidated board.
    hal = BoardHal{};
    return false;
}

}  // namespace fw
