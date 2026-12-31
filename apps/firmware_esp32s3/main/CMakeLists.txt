idf_component_register(
    SRCS "app_main.cpp" "hal_esp32s3.cpp"
    INCLUDE_DIRS "."
    REQUIRES pet_core hal_contract heap
)
