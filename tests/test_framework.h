#pragma once

#include <cmath>
#include <cstdio>
#include <exception>
#include <string>
#include <vector>

namespace testfw {

struct TestCase {
    const char* name;
    void (*fn)();
};

inline std::vector<TestCase>& registry() {
    static std::vector<TestCase> r;
    return r;
}

inline int& failures() {
    static int f = 0;
    return f;
}

struct Registrar {
    Registrar(const char* name, void (*fn)()) { registry().push_back({name, fn}); }
};

inline void expect(bool cond, const char* expr, const char* file, int line) {
    if (!cond) {
        std::fprintf(stderr, "  [FAIL] %s:%d: %s\n", file, line, expr);
        ++failures();
    }
}

inline void expect_near(double a, double b, double tol, const char* expr, const char* file, int line) {
    if (std::fabs(a - b) > tol) {
        std::fprintf(stderr, "  [FAIL] %s:%d: %s (got %.6f, expected %.6f, tol %.6f)\n",
                     file, line, expr, a, b, tol);
        ++failures();
    }
}

inline int run_all() {
    int passed = 0;
    int failed_tests = 0;
    for (const auto& tc : registry()) {
        const int before = failures();
        std::printf("[TEST] %s ... ", tc.name);
        try {
            tc.fn();
        } catch (const std::exception& e) {
            std::fprintf(stderr, "\n  [EXCEPTION] %s\n", e.what());
            ++failures();
        }
        if (failures() == before) {
            std::printf("PASS\n");
            ++passed;
        } else {
            std::printf("FAIL\n");
            ++failed_tests;
        }
    }
    std::printf("\nSummary: %d passed, %d failed (%d total assertions failed)\n",
                passed, failed_tests, failures());
    return failed_tests == 0 ? 0 : 1;
}

}  // namespace testfw

#define TEST_CASE(name) \
    static void name(); \
    static ::testfw::Registrar reg_##name(#name, &name); \
    static void name()

#define EXPECT_TRUE(cond) ::testfw::expect((cond), #cond, __FILE__, __LINE__)
#define EXPECT_FALSE(cond) ::testfw::expect(!(cond), "!(" #cond ")", __FILE__, __LINE__)
#define EXPECT_EQ(a, b) ::testfw::expect((a) == (b), #a " == " #b, __FILE__, __LINE__)
#define EXPECT_LE(a, b) ::testfw::expect((a) <= (b), #a " <= " #b, __FILE__, __LINE__)
#define EXPECT_GE(a, b) ::testfw::expect((a) >= (b), #a " >= " #b, __FILE__, __LINE__)
#define EXPECT_NEAR(a, b, tol) ::testfw::expect_near(static_cast<double>(a), static_cast<double>(b), static_cast<double>(tol), #a " ~= " #b, __FILE__, __LINE__)
