cmake_minimum_required(VERSION 3.20)

add_executable(pet_core_tests
    test_pet_core.cpp
)

target_link_libraries(pet_core_tests PRIVATE pet_core)
target_compile_features(pet_core_tests PRIVATE cxx_std_20)

if(MSVC)
    target_compile_options(pet_core_tests PRIVATE /W4 /utf-8)
else()
    target_compile_options(pet_core_tests PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_test(NAME pet_core_tests COMMAND pet_core_tests)
