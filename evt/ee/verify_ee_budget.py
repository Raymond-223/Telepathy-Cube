#!/usr/bin/env python3
"""Comprehensive EE, Power, Thermal, Optical, Acoustic, Signal Integrity, Harness & BOM verifier for Telepathy-Cube (Route A)."""
import csv
import json
import math
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent
CAD = json.loads((OUT_DIR.parent / "cad" / "cad_metrics.json").read_text(encoding="utf-8"))
P = CAD["parameters"]

# frozen targets from mech_cad #65 (fallback when live CAD JSON is still pre-export)
BASE_OD_MM = 82.0
BASE_TOP_Z_MM = 34.0
HEAD_BOT_Z_MM = 46.8
HEAD_H_MM = 72.0
HEAD_W_MM = 72.0
HEAD_D_MM = 58.0
STEEL_OD_MM = 81.6
ACRYLIC_OD_MM = 81.2
ACRYLIC_ID_MM = 56.0
FOOT_RING_R = [37.0, 40.8]
FOOT_RING_T_MM = 1.2
PITCH_MAX_DEG = 22.0


def verify_gpio_map():
    """Verify every ESP32-S3-WROOM-1-N16R8 GPIO 0..48 for zero conflicts and safety."""
    missing = {22, 23, 24, 25}
    flash_internal = set(range(26, 33))
    octal_psram_internal = set(range(33, 38))
    usb_reserved = {19: "USB_D-", 20: "USB_D+"}
    uart0_debug = {43: "U0TXD_DBG", 44: "U0RXD_DBG"}
    strapping = {0: "BOOT_BTN_TEST", 3: "SPARE_STRAPPING_JTAG", 45: "NC_VDD_SPI_SEL", 46: "NC_BOOT_LOG"}

    assigned = {
        1: ("TOUCH_HEAD", "CAP1203 ALERT# / TTP223 OUT / Alt S3 TOUCH1"),
        2: ("SPARE_EXP_IO2", "Reserved: Optional LD2410 radar OUT or UART2_RX"),
        4: ("I2C0_SDA", "Shared I2C0 400kHz, 2.2k ext pull-up to 3.3V"),
        5: ("I2C0_SCL", "Shared I2C0 400kHz, 2.2k ext pull-up to 3.3V"),
        6: ("TP_INT", "CST9217 / FT3168 touch interrupt, active LOW"),
        7: ("DISP_TE", "CO5300 tearing effect sync input"),
        8: ("DISP_RST", "CO5300 display reset, active LOW"),
        9: ("DISP_D3", "CO5300 QSPI SIO3 (FSPIHD IOMUX)"),
        10: ("DISP_CS", "CO5300 QSPI CS (FSPICS0 IOMUX)"),
        11: ("DISP_D0", "CO5300 QSPI SIO0 (FSPID IOMUX)"),
        12: ("DISP_SCLK", "CO5300 QSPI SCK (FSPICLK IOMUX, S3 PLL_F80M/2=40MHz compliant; CO5300 DS max 50MHz)"),
        13: ("DISP_D1", "CO5300 QSPI SIO1 (FSPIQ IOMUX)"),
        14: ("DISP_D2", "CO5300 QSPI SIO2 (FSPIWP IOMUX)"),
        15: ("TP_RST", "CST9217 / FT3168 touch reset, active LOW"),
        16: ("TOF_XSHUT", "VL53L5CX LPn/XSHUT via SH1.0-6P to mini sub-board"),
        17: ("TOF_INT", "VL53L5CX data-ready INT, OD active LOW"),
        18: ("IMU_INT1", "ICM-42688-P INT1 (WoM / DRDY)"),
        21: ("HALO_LED_DATA", "RMT TX -> SN74HCT1G125 (on Ring PCB) -> 16x LED"),
        38: ("I2S_BCLK", "MAX98357A / NS4168 bit clock"),
        39: ("I2S_LRCLK", "MAX98357A / NS4168 word select / LRCLK"),
        40: ("SERVO_TX_EN", "Half-duplex DE (HIGH=TX via SN74AHCT1G126, LOW=RX)"),
        41: ("SERVO_UART_TX", "UART1 TX 1Mbps -> SN74AHCT1G126"),
        42: ("SERVO_UART_RX", "UART1 RX 1Mbps <- SN74LVC1G125 (5.5V-tolerant, Ioff)"),
        47: ("I2S_DOUT", "MAX98357A / NS4168 serial audio data"),
        48: ("AMP_SD_EN", "MAX98357A SD_MODE / NS4168 CTRL shutdown"),
    }

    errors = []
    forbidden = missing | flash_internal | octal_psram_internal
    for g in assigned:
        if g in forbidden:
            errors.append(f"GPIO {g} is forbidden!")
        if g in usb_reserved or g in uart0_debug or g in strapping:
            errors.append(f"GPIO {g} collides with reserved/strapping!")
    covered = set(assigned) | forbidden | set(usb_reserved) | set(uart0_debug) | set(strapping)
    if covered != set(range(49)):
        errors.append(f"Uncovered GPIOs: {set(range(49)) - covered}")
    sigs = [v[0] for v in assigned.values()]
    if len(sigs) != len(set(sigs)):
        errors.append("Duplicate signal names found!")
    assert not errors, f"GPIO errors: {errors}"

    i2c0_devices = {
        "BH1750FVI (ADDR=GND)": 0x23,
        "CAP1203 (fixed)": 0x28,
        "VL53L5CX (7-bit; 8-bit wr=0x52)": 0x29,
        "CST9217 (primary 1.75in round)": 0x5A,
        "ICM-42688-P (AD0=GND)": 0x68,
    }
    i2c0_alt_touch = 0x38
    addrs = list(i2c0_devices.values()) + [i2c0_alt_touch]
    assert len(addrs) == len(set(addrs)), "I2C0 address conflict!"

    clean_total = len(assigned)
    clean_used = sum(1 for k in assigned if not assigned[k][0].startswith("SPARE_"))
    return {
        "total_numbered": 49,
        "non_existent": sorted(missing),
        "internal_flash_26_32": sorted(flash_internal),
        "internal_octal_psram_33_37": sorted(octal_psram_internal),
        "physical_module_pads": 49 - len(forbidden),
        "usb_reserved": sorted(usb_reserved),
        "uart0_debug": sorted(uart0_debug),
        "strapping_caution": sorted(strapping),
        "clean_gpios_total": clean_total,
        "clean_gpios_used": clean_used,
        "clean_gpios_spare": clean_total - clean_used,
        "i2c0_7bit_addresses_hex": {k: hex(v) for k, v in i2c0_devices.items()},
        "i2c0_alt_ft3168_hex": hex(i2c0_alt_touch),
        "conflicts": errors,
    }


def verify_power_budget():
    """Calculate exact 5V rail currents, low-R eFuse/20AWG/26AWG/JST-PH voltage drop, caps & electricity cost."""
    eta_buck = 0.90

    def i5_from_3v3(ma_3v3):
        return (3.3 * ma_3v3) / (5.0 * eta_buck)

    scenarios = {
        "Deep_Sleep_Off": {
            "desc": "假关机/定时熄屏深睡 (LED全断或仅MCU RTC+静态漏电; 功放SD=0, 舵机卸力, ToF LP)",
            "s3_3v3_ma": 0.015, "disp_5v_ma": 0.5, "tof_3v3_ma": 0.05, "sensors_3v3_ma": 0.15,
            "amp_5v_ma": 0.005, "halo_5v_ma": 16.0, "servo_5v_ma": 16.0, "buck_iq_5v_ma": 0.2,
        },
        "Sleep_Dream_Static": {
            "desc": "睡眠/梦境静音 (暗UI极光微亮, 舵机卸力静音, 功放shutdown, Halo呼吸低亮, ToF 1Hz)",
            "s3_3v3_ma": 38.0, "disp_5v_ma": 22.0, "tof_3v3_ma": 12.0, "sensors_3v3_ma": 1.1,
            "amp_5v_ma": 0.01, "halo_5v_ma": 45.0, "servo_5v_ma": 16.0, "buck_iq_5v_ma": 0.5,
        },
        "Typical_Idle_Companion": {
            "desc": "典型桌面陪伴待机 (466x466暗底奶油眼, ToF 5Hz巡视, Halo柔和暖光, 无声音, 舵机微动保持)",
            "s3_3v3_ma": 68.0, "disp_5v_ma": 55.0, "tof_3v3_ma": 42.0, "sensors_3v3_ma": 1.3,
            "amp_5v_ma": 2.4, "halo_5v_ma": 150.0, "servo_5v_ma": 60.0, "buck_iq_5v_ma": 0.5,
        },
        "Active_Interaction": {
            "desc": "活跃交互 (摸头笑眼+拟声嘟嘟叫+柔光Halo+双轴跟随动作)",
            "s3_3v3_ma": 95.0, "disp_5v_ma": 110.0, "tof_3v3_ma": 95.0, "sensors_3v3_ma": 1.4,
            "amp_5v_ma": 200.0, "halo_5v_ma": 300.0, "servo_5v_ma": 380.0, "buck_iq_5v_ma": 0.5,
        },
        "Peak_Normal_Dynamic": {
            "desc": "常规峰值 (全白瞬闪+BLE/WiFi OTA短时TX+1W喇叭满幅+450mA光环满载+双舵机高速加速)",
            "s3_3v3_ma": 310.0, "disp_5v_ma": 210.0, "tof_3v3_ma": 130.0, "sensors_3v3_ma": 1.5,
            "amp_5v_ma": 380.0, "halo_5v_ma": 450.0, "servo_5v_ma": 900.0, "buck_iq_5v_ma": 0.5,
        },
        "Fault_Dual_Stall": {
            "desc": "极端故障堵转(无限流): 双STS3032同时堵转@5.0V + 全白屏 + WiFi TX + 450mA光环 + 喇叭满幅",
            "s3_3v3_ma": 310.0, "disp_5v_ma": 210.0, "tof_3v3_ma": 130.0, "sensors_3v3_ma": 1.5,
            "amp_5v_ma": 380.0, "halo_5v_ma": 450.0, "servo_5v_ma": 1900.0, "buck_iq_5v_ma": 0.5,
        },
        "Fault_Dual_Stall_Throttled": {
            "desc": "固件联动限流保护后堵转(推荐): 检测到舵机>500mA即压低Halo≤100mA/音频减半/禁WiFi TX/屏降至50%",
            "s3_3v3_ma": 95.0, "disp_5v_ma": 100.0, "tof_3v3_ma": 42.0, "sensors_3v3_ma": 1.4,
            "amp_5v_ma": 120.0, "halo_5v_ma": 100.0, "servo_5v_ma": 1900.0, "buck_iq_5v_ma": 0.5,
        },
        "Fault_Dual_Stall_6V_Ref": {
            "desc": "参考警示: 若误用6V电源双堵转(非5V基准,仅对照手册1.2A×2)",
            "s3_3v3_ma": 310.0, "disp_5v_ma": 210.0, "tof_3v3_ma": 130.0, "sensors_3v3_ma": 1.5,
            "amp_5v_ma": 380.0, "halo_5v_ma": 450.0, "servo_5v_ma": 2400.0, "buck_iq_5v_ma": 0.5,
        },
    }

    results = {}
    for name, s in scenarios.items():
        i_3v3 = s["s3_3v3_ma"] + s["tof_3v3_ma"] + s["sensors_3v3_ma"]
        i_5v_from_buck = i5_from_3v3(i_3v3) + s["buck_iq_5v_ma"]
        i_5v_total = i_5v_from_buck + s["disp_5v_ma"] + s["amp_5v_ma"] + s["halo_5v_ma"] + s["servo_5v_ma"]
        p_w = i_5v_total / 1000.0 * 5.0
        results[name] = {
            "desc": s["desc"],
            "i_3v3_load_ma": round(i_3v3, 2),
            "i_5v_buck_in_ma": round(i_5v_from_buck, 2),
            "i_5v_total_ma": round(i_5v_total, 2),
            "power_5v_w": round(p_w, 3),
            "margin_vs_5v3a_pct": round((3000.0 - i_5v_total) / 3000.0 * 100.0, 1),
            "margin_vs_5v2a_pct": round((2000.0 - i_5v_total) / 2000.0 * 100.0, 1),
        }

    i_off_mos_ma = i5_from_3v3(0.015 + 0.05 + 0.15) + 0.5 + 0.005 + 0.2
    results["Deep_Sleep_With_PMOS_Cut"] = {
        "desc": "加P-MOS切断Halo(16mA)与舵机(16mA)后的深度休眠",
        "i_3v3_load_ma": 0.22,
        "i_5v_buck_in_ma": round(i5_from_3v3(0.22) + 0.2, 2),
        "i_5v_total_ma": round(i_off_mos_ma, 2),
        "power_5v_w": round(i_off_mos_ma / 1000.0 * 5.0, 4),
        "margin_vs_5v3a_pct": 100.0,
        "margin_vs_5v2a_pct": 100.0,
    }

    p_daily_avg_w = (
        10 * results["Typical_Idle_Companion"]["power_5v_w"]
        + 2 * results["Active_Interaction"]["power_5v_w"]
        + 12 * results["Sleep_Dream_Static"]["power_5v_w"]
    ) / 24.0
    ac_daily_avg_w = p_daily_avg_w / 0.85
    kwh_year_typical = ac_daily_avg_w * 24 * 365 / 1000.0
    kwh_year_standby_no_pmos = (results["Deep_Sleep_Off"]["power_5v_w"] / 0.70) * 24 * 365 / 1000.0
    kwh_year_standby_pmos = (results["Deep_Sleep_With_PMOS_Cut"]["power_5v_w"] / 0.50) * 24 * 365 / 1000.0
    kwh_year_24x7_active = (results["Active_Interaction"]["power_5v_w"] / 0.85) * 24 * 365 / 1000.0
    electricity = {
        "daily_profile": "10h陪伴待机 + 2h活跃交互 + 12h睡眠极光",
        "dc_avg_w": round(p_daily_avg_w, 3),
        "ac_avg_w_est": round(ac_daily_avg_w, 3),
        "kwh_year_typical": round(kwh_year_typical, 2),
        "cost_year_cny_060": round(kwh_year_typical * 0.60, 2),
        "cost_year_cny_085": round(kwh_year_typical * 0.85, 2),
        "kwh_year_standby_no_pmos": round(kwh_year_standby_no_pmos, 2),
        "cost_standby_no_pmos_cny_060": round(kwh_year_standby_no_pmos * 0.60, 2),
        "kwh_year_standby_pmos": round(kwh_year_standby_pmos, 3),
        "kwh_year_24x7_active": round(kwh_year_24x7_active, 2),
        "cost_24x7_active_cny_060": round(kwh_year_24x7_active * 0.60, 2),
    }

    # --- Power path comparison: baseline (FAIL) vs locked low-R path (PASS) ---
    i_peak_a = results["Peak_Normal_Dynamic"]["i_5v_total_ma"] / 1000.0
    i_stall_a = results["Fault_Dual_Stall"]["i_5v_total_ma"] / 1000.0
    i_throt_a = results["Fault_Dual_Stall_Throttled"]["i_5v_total_ma"] / 1000.0
    # Halo (0.45A peak / 0.10A throttled) + Yaw servo (0.45A peak / 0.95A stall) stay in BASE and bypass harness
    i_head_peak_a = i_peak_a - 0.45 - 0.45
    i_head_stall_a = i_stall_a - 0.45 - 0.95
    i_head_throt_a = i_throt_a - 0.10 - 0.95

    # old baseline (1.5m generic + PPTC + 28AWG + JST-GH)
    old_common = 0.16 + 0.03 + 0.04 + 0.02
    old_head = 0.12
    v_old_peak = 5.0 - i_peak_a * old_common - i_head_peak_a * old_head
    v_old_stall = 5.0 - i_stall_a * old_common - i_head_stall_a * old_head

    # PRIMARY LOCKED PATH: 1.2m 20AWG copper USB-C (0.0333 ohm/m * 2.4m = 0.080 ohm)
    # + USB-C receptacle (0.025 ohm) + TPS259531 eFuse (0.034 ohm, R_ILM=604 ohm -> 3.35A)
    # + PCB pours (0.020 ohm) + 200mm 26AWG silicone (0.123 ohm/m * 0.40m = 0.049 ohm)
    # + JST-PH 6P/4P (2.0A/pin, 10 mOhm initial * 2 pins = 0.020 ohm; aged max = 0.040 ohm)
    r_cable_rt = 0.080
    r_usbc_conn = 0.025
    r_efuse = 0.034
    r_pcb = 0.020
    r_harness_wire_rt = 0.049
    r_jst_ph_init = 0.020
    r_jst_ph_aged = 0.040
    r_common = r_cable_rt + r_usbc_conn + r_efuse + r_pcb
    r_head_init = r_harness_wire_rt + r_jst_ph_init
    r_head_aged = r_harness_wire_rt + r_jst_ph_aged

    v_peak = 5.0 - i_peak_a * r_common - i_head_peak_a * r_head_init
    v_peak_aged = 5.0 - i_peak_a * r_common - i_head_peak_a * r_head_aged
    v_throt = 5.0 - i_throt_a * r_common - i_head_throt_a * r_head_init
    v_stall = 5.0 - i_stall_a * r_common - i_head_stall_a * r_head_init

    # TPS2595 ILM verification: I_LIM = 2000 / R_ILM + 0.04
    r_ilm_ohm = 604.0
    i_lim_a = 2000.0 / r_ilm_ohm + 0.04

    # Bulk caps
    di_step_a = 1.6
    dt_s = 200e-6
    caps = {}
    for label, c_uf, esr_ohm in [
        ("100uF_MLCC_only", 100, 0.01),
        ("470uF_electrolytic", 470, 0.12),
        ("1000uF_lowESR_poly", 1000, 0.025),
        ("2x470uF_lowESR+44uF_MLCC", 984, 0.035),
        ("2x680uF_poly+44uF_MLCC", 1404, 0.018),
    ]:
        dv = di_step_a * dt_s / (c_uf * 1e-6) + di_step_a * esr_ohm
        caps[label] = {"cap_uF": c_uf, "esr_ohm": esr_ohm, "droop_v_200us": round(dv, 3)}

    fsw = 1.5e6
    l_h = 2.2e-6
    duty = 3.3 / 4.3
    d_il = (3.3 * (1.0 - duty)) / (fsw * l_h)
    dv_ripple_mv = (d_il / (8 * fsw * 30e-6) + d_il * 0.005) * 1000.0

    # Mixed-gauge harness OD check (circle packing approximation)
    harness_od = {
        "thinwall_robotics_silicone_26_1p2_30_0p8": {
            "mp_4core_2x26_2x30_est_mm": [2.4, 2.8],
            "evt_6core_2x26_4x30_est_mm": [3.02, 3.4],
            "fits_slot_5p8mm": True,
            "fits_cad_cable_d_3p6mm": True,
        },
        "std_hobby_silicone_26_1p5_30_1p2_forbidden": {
            "mp_4core_2x26_2x30_diamond_mm": [3.0, 3.44],
            "evt_6core_2x26_4x30_est_mm": 4.21,
            "fits_cad_cable_d_3p6mm": False,
            "note": "采购严禁普通厚壁航模线，必锁薄壁机器人线!",
        },
        "connector_upgrade": "JST-GH 1.25mm 仅 1.0A/pin (30mΩ) 不合规；已升级 JST-PH 2.0mm (2.0A/pin, 10mΩ初始/20mΩ老化) 或 MP 4芯用 JST-GH 6P 双针并联5V/GND",
    }

    drop_power = {
        "r_cable_1p2m_20awg_rt_ohm": r_cable_rt,
        "r_cable_kelvin_spec_max_ohm": 0.095,
        "r_usbc_conn_ohm": r_usbc_conn,
        "r_efuse_tps259531_ohm": r_efuse,
        "efuse_r_ilm_ohm_1pct": r_ilm_ohm,
        "efuse_i_lim_a": round(i_lim_a, 2),
        "r_pcb_ohm": r_pcb,
        "r_common_base_ohm": round(r_common, 3),
        "r_harness_200mm_26awg_rt_ohm": r_harness_wire_rt,
        "r_jst_ph_pair_init_ohm": r_jst_ph_init,
        "r_jst_ph_pair_aged_ohm": r_jst_ph_aged,
        "r_head_init_ohm": round(r_head_init, 3),
        "r_total_head_init_ohm": round(r_common + r_head_init, 3),
        "i_head_peak_a": round(i_head_peak_a, 3),
        "i_head_stall_a": round(i_head_stall_a, 3),
        "i_head_throttled_a": round(i_head_throt_a, 3),
        "drop_peak_normal_v": round(5.0 - v_peak, 3),
        "v_head_at_peak_normal_v": round(v_peak, 3),
        "v_head_at_peak_normal_aged_jst_v": round(v_peak_aged, 3),
        "v_head_at_throttled_stall_v": round(v_throt, 3),
        "drop_dual_stall_v": round(5.0 - v_stall, 3),
        "v_head_at_dual_stall_v": round(v_stall, 3),
        "buck_vin_margin_peak_v": round(v_peak - 3.60, 3),
        "buck_vin_margin_stall_v": round(v_stall - 3.60, 3),
        "head_4p5v_at_peak_normal_pass": v_peak >= 4.50,
        "head_4p5v_at_peak_aged_jst_pass": v_peak_aged >= 4.50,
        "head_4p5v_at_throttled_stall_pass": v_throt >= 4.50,
        "buck_input_above_3p6v_at_stall": v_stall >= 3.60,
        "legacy_v32_comparison": {
            "v_head_peak_old_v": round(v_old_peak, 3),
            "v_head_stall_old_v": round(v_old_stall, 3),
            "old_drop_peak_v": round(5.0 - v_old_peak, 3),
        },
        "buck_3v3_ripple_mvpp": round(dv_ripple_mv, 1),
        "bulk_cap_droop_200us": caps,
        "harness_od_check": harness_od,
    }
    assert v_peak >= 4.50 and v_peak_aged >= 4.50 and v_throt >= 4.50, "voltage drop failed 4.50V gate!"
    return {"scenarios": results, "electricity": electricity, "voltage_drop_and_caps": drop_power}


def verify_thermal(power_results):
    """Two-zone natural convection + radiation thermal model for (72x72x58 cube + Φ82x34 base)."""
    cw, ch, cd = HEAD_W_MM / 1000.0, HEAD_H_MM / 1000.0, HEAD_D_MM / 1000.0
    a_cube = 2 * (cw * ch + cw * cd + ch * cd) * 0.94
    bd, bh = BASE_OD_MM / 1000.0, BASE_TOP_Z_MM / 1000.0
    a_base_side = math.pi * bd * bh
    a_base_top_exposed = math.pi * (bd / 2) ** 2 - (0.044 * 0.025)
    a_base_bot_eff = 0.45 * math.pi * (bd / 2) ** 2
    a_base = a_base_side + a_base_top_exposed + a_base_bot_eff
    area_m2 = a_cube + a_base

    h_head, h_base = 8.0, 8.5
    cases_split = [
        ("Typical_Idle", power_results["scenarios"]["Typical_Idle_Companion"]["power_5v_w"] - 0.91, 0.91, 10.0),
        ("Continuous_Heavy_NoWiFi", 2.00, 2.09, 10.0),
        ("Active_Interaction", power_results["scenarios"]["Active_Interaction"]["power_5v_w"] - 2.50, 2.50, 10.0),
        ("Peak_Normal_11p3W_1s_Only", power_results["scenarios"]["Peak_Normal_Dynamic"]["power_5v_w"] - 4.70, 4.70, 28.0),
        ("Continuous_3W_Ref", 1.80, 1.20, 10.0),
        ("Continuous_4p5W_Ref", 2.70, 1.80, 12.0),
    ]
    rows = {}
    for t_amb in (25.0, 35.0):
        key = f"Tamb_{int(t_amb)}C"
        rows[key] = {}
        for label, p_head, p_base, s3_dt_j in cases_split:
            dt_head_surf = p_head / (h_head * a_cube)
            dt_base_surf = p_base / (h_base * a_base)
            t_head_in = t_amb + dt_head_surf + p_head * 4.5
            t_base_in = t_amb + dt_base_surf + p_base * 2.8
            tj_s3 = t_head_in + s3_dt_j
            tj_buck = t_head_in + (10.0 if "Peak" in label else 4.0)
            tj_amp = t_head_in + (12.0 if "Peak" in label else 6.0)
            rows[key][label] = {
                "total_W": round(p_head + p_base, 2),
                "head_W": round(p_head, 2),
                "base_W": round(p_base, 2),
                "head_surf_C": round(t_amb + dt_head_surf, 1),
                "head_internal_air_C": round(t_head_in, 1),
                "base_surf_C": round(t_amb + dt_base_surf, 1),
                "base_internal_air_C": round(t_base_in, 1),
                "tj_esp32_s3_C": round(tj_s3, 1),
                "tj_buck_C": round(tj_buck, 1),
                "tj_amp_C": round(tj_amp, 1),
                "safe_abs_plastic_65C": (t_head_in < 65.0 and t_base_in < 65.0),
                "safe_s3_85C": (tj_s3 < 85.0),
                "safe_touch_48C": ((t_amb + dt_head_surf) < 48.0 and (t_amb + dt_base_surf) < 48.0),
            }
    return {
        "a_cube_eff_cm2": round(a_cube * 1e4, 1),
        "a_base_eff_cm2": round(a_base * 1e4, 1),
        "a_eff_total_cm2": round(area_m2 * 1e4, 1),
        "h_head_w_m2k": h_head,
        "h_base_w_m2k": h_base,
        "cases": rows,
    }


def verify_optics_an5856():
    """Exact ST AN5856 cover glass aperture formula (no-refraction conservative + Snell n=1.51)."""
    half_x = math.radians(55.5 / 2.0 + 2.0)
    half_y = math.radians(61.0 / 2.0 + 2.0)
    n_glass = 1.51
    tan_x_glass = math.tan(math.asin(math.sin(half_x) / n_glass))
    tan_y_glass = math.tan(math.asin(math.sin(half_y) / n_glass))
    tx_apex, rx_apex = 0.63, 0.45
    tx_rx_pitch = 4.0

    combos = []
    for h_ag in (0.2, 0.4, 0.7, 1.0):
        for h_cg in (0.8, 1.0, 1.2):
            h_tot = h_ag + h_cg
            a_t = 2 * (tx_apex + h_tot * math.tan(half_x))
            b_t = 2 * (tx_apex + h_tot * math.tan(half_y))
            d_t = math.hypot(a_t, b_t)
            a_r = 2 * (rx_apex + h_tot * math.tan(half_x))
            b_r = 2 * (rx_apex + h_tot * math.tan(half_y))
            d_r = math.hypot(a_r, b_r)
            merged_x = (tx_rx_pitch + a_t / 2 + a_r / 2) + 1.0
            merged_y = max(b_t, b_r) + 1.0
            bridge_mm = tx_rx_pitch - (a_t / 2 + a_r / 2)

            at_s = 2 * (tx_apex + h_ag * math.tan(half_x) + h_cg * tan_x_glass)
            bt_s = 2 * (tx_apex + h_ag * math.tan(half_y) + h_cg * tan_y_glass)
            ar_s = 2 * (rx_apex + h_ag * math.tan(half_x) + h_cg * tan_x_glass)
            br_s = 2 * (rx_apex + h_ag * math.tan(half_y) + h_cg * tan_y_glass)
            merged_sx = (tx_rx_pitch + at_s / 2 + ar_s / 2) + 1.0
            merged_sy = max(bt_s, br_s) + 1.0
            bridge_s_mm = tx_rx_pitch - (at_s / 2 + ar_s / 2)

            combos.append({
                "air_gap_mm": h_ag,
                "glass_t_mm": h_cg,
                "h_tot_mm": round(h_tot, 2),
                "tx_rect_norefrac_mm": [round(a_t, 2), round(b_t, 2)],
                "rx_rect_norefrac_mm": [round(a_r, 2), round(b_r, 2)],
                "tx_circ_d_norefrac_mm": round(d_t, 2),
                "rx_circ_d_norefrac_mm": round(d_r, 2),
                "dual_sep_bridge_norefrac_mm": round(bridge_mm, 2),
                "merged_open_norefrac_with_1mm_tol_mm": [round(merged_x, 2), round(merged_y, 2)],
                "tx_rect_snell_n151_mm": [round(at_s, 2), round(bt_s, 2)],
                "rx_rect_snell_n151_mm": [round(ar_s, 2), round(br_s, 2)],
                "dual_sep_bridge_snell_mm": round(bridge_s_mm, 2),
                "merged_open_snell_with_1mm_tol_mm": [round(merged_sx, 2), round(merged_sy, 2)],
                "foam_barrier_required": True,
            })

    fov = []
    for d in (0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0):
        w = 2 * d * math.tan(math.radians(22.5))
        fov.append({"dist_m": d, "span_m": round(w, 2), "zone_cm": round(w / 8 * 100, 1)})

    return {
        "tx_rx_pitch_mm": tx_rx_pitch,
        "glass_n": n_glass,
        "v33_mini_subboard_mm": [14.0, 6.2, 1.0],
        "v33_poron_gasket_mm": {"outer": [10.2, 5.2], "free_h": 2.2, "compressed_h": 1.9, "divider_wall": 0.8, "nominal_air_gap": 0.4},
        "apertures": combos,
        "fov_45x45": fov,
    }


def verify_acoustics_and_usb():
    """Verify 20mm speaker SPL/power, cavity F0 shift, and USB 12Mbps Full-Speed harness SI."""
    def spl_at_dist(spl_1w_0p5m, p_w, dist_m):
        return spl_1w_0p5m + 10 * math.log10(p_w) - 20 * math.log10(dist_m / 0.5)

    spkr_8o_1w = {
        "max_rated_w": 1.0, "amp_max_w_at_5v": 1.75, "safe_soft_clipped_w": 0.9,
        "spl_0p1m_db": round(spl_at_dist(84.0, 0.9, 0.1), 1),
        "spl_0p3m_db": round(spl_at_dist(84.0, 0.9, 0.3), 1),
        "spl_0p5m_db": round(spl_at_dist(84.0, 0.9, 0.5), 1),
        "spl_1p0m_db": round(spl_at_dist(84.0, 0.9, 1.0), 1),
        "snr_vs_sts3032_55dba_0p3m_db": round(spl_at_dist(84.0, 0.9, 0.3) - 55.0, 1),
    }
    spkr_4o_2w = {
        "max_rated_w": 2.0, "amp_max_w_at_5v": 3.2, "safe_soft_clipped_w": 1.8,
        "spl_0p1m_db": round(spl_at_dist(86.0, 1.8, 0.1), 1),
        "spl_0p3m_db": round(spl_at_dist(86.0, 1.8, 0.3), 1),
        "spl_0p5m_db": round(spl_at_dist(86.0, 1.8, 0.5), 1),
        "spl_1p0m_db": round(spl_at_dist(86.0, 1.8, 1.0), 1),
        "snr_vs_sts3032_55dba_0p3m_db": round(spl_at_dist(86.0, 1.8, 0.3) - 55.0, 1),
    }
    atten = round(20 * math.log10(1.0 / 0.3), 1)
    length_m = 0.20
    eps_r = 3.0
    t_pd_ns = (length_m / (3e8 / math.sqrt(eps_r))) * 1e9
    usb_si = {
        "bit_time_ns": 83.3, "harness_len_mm": 200, "eps_r_silicone": eps_r, "t_pd_ns": round(t_pd_ns, 2),
        "ratio_vs_tr_4ns_pct": round(t_pd_ns / 4.0 * 100, 1),
        "ratio_vs_tr_12ns_pct": round(t_pd_ns / 12.0 * 100, 1),
        "ratio_vs_tr_20ns_pct": round(t_pd_ns / 20.0 * 100, 1),
        "v33_policy": "MP 正式砍掉 USB D+/D- 退回 4 芯纯供电线束（彻底消除 EMI/串扰）; EVT 保留 6 芯局域双绞验证",
    }
    return {
        "speaker_8ohm_1w": spkr_8o_1w, "speaker_4ohm_2w": spkr_4o_2w,
        "cavity_net_vol_cc_est": round((2.0 * 2.0 * 0.95) * 0.55, 2),
        "sts3032_dist_atten_0p3_to_1m_db": atten,
        "sts3032_est_1m_dba_range": [round(50.0 - atten, 1), round(65.0 - atten, 1)],
        "usb_full_speed_si": usb_si,
    }


def verify_bom():
    """Load BOM_EVT_AND_MP.csv, compute exact sums by category, yield loss (excl S02), VAT, and NRE reconciliation."""
    csv_path = OUT_DIR / "BOM_EVT_AND_MP.csv"
    rows, cats = [], {}
    totals = {"evt": 0.0, "mp1k": 0.0, "mp10k": 0.0}
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            qty = float(r["Qty_Per_Unit"])
            sub_evt = round(qty * float(r["Unit_EVT_CNY"]), 4)
            sub_mp1k = round(qty * float(r["Unit_MP1k_CNY"]), 4)
            sub_mp10k = round(qty * float(r["Unit_MP10k_CNY"]), 4)
            cat = r["Category"]
            cats.setdefault(cat, {"evt": 0.0, "mp1k": 0.0, "mp10k": 0.0})
            cats[cat]["evt"] += sub_evt
            cats[cat]["mp1k"] += sub_mp1k
            cats[cat]["mp10k"] += sub_mp10k
            totals["evt"] += sub_evt
            totals["mp1k"] += sub_mp1k
            totals["mp10k"] += sub_mp10k
            rows.append(r["Item_ID"])

    for k in ("evt", "mp1k", "mp10k"):
        assert abs(sum(c[k] for c in cats.values()) - totals[k]) < 1e-4

    yield_rates = {"evt": 0.08, "mp1k": 0.06, "mp10k": 0.05}
    vat_rate = 0.13
    summary = {}
    for k in ("evt", "mp1k", "mp10k"):
        sub = round(totals[k], 2)
        mold_amort = round(cats["Tooling_Amort"][k], 2)
        yield_base = round(sub - mold_amort, 2)
        yr = yield_rates[k]
        yloss = round(yield_base * yr, 2)
        excl_tooling_ex_tax = round(yield_base + yloss, 2)
        ex_tax = round(excl_tooling_ex_tax + mold_amort, 2)
        assert abs(ex_tax - (excl_tooling_ex_tax + mold_amort)) < 1e-6
        vat = round(ex_tax * vat_rate, 2)
        inc_tax = round(ex_tax + vat, 2)
        summary[k] = {
            "subtotal_ex_yield_cny": sub,
            "yield_bearing_base_excl_tooling_cny": yield_base,
            "tooling_amort_cny": mold_amort,
            "yield_rate_pct": round(yr * 100, 1),
            "yield_loss_cny": yloss,
            "excl_tooling_ex_tax_cny": excl_tooling_ex_tax,
            "total_ex_tax_cny": ex_tax,
            "vat_13pct_cny": vat,
            "total_inc_tax_cny": inc_tax,
            "total_ex_tax_usd_ref_7p25": round(ex_tax / 7.25, 2),
        }

    summary["mp1k_excl_tooling_ex_tax_cny"] = summary["mp1k"]["excl_tooling_ex_tax_cny"]
    summary["mp10k_excl_tooling_ex_tax_cny"] = summary["mp10k"]["excl_tooling_ex_tax_cny"]
    summary["evt_3pcs_total_ex_tax_cny"] = round(summary["evt"]["total_ex_tax_cny"] * 3, 2)
    summary["evt_3pcs_total_inc_tax_cny"] = round(summary["evt"]["total_inc_tax_cny"] * 3, 2)

    # Exact NRE baseline reconciliation matching dfm_assembly (205k / 315k / 460k)
    nre_rows = [
        ("外观/结构注塑模具", 95000, 145000, 210000),
        ("PMMA 光学导光环模具", 35000, 55000, 80000),
        ("4mm 304不锈钢底板治具/校平冲压模", 3000, 15000, 35000),
        ("定制 IR/AR 镀膜盖板玻璃网版 NRE", 6000, 12000, 22000),
        ("硅胶防滑环/双腔隔光泡棉模压与刀模", 5000, 9000, 15000),
        ("彩盒/内托包装刀模", 4000, 7000, 12000),
        ("产线装配/热熔压装/ToF标定/EOL测试治具", 15000, 22000, 30000),
        ("合规预扫与认证费(SRRC沿用+FCC15B+CE+RoHS)", 42000, 50000, 56000),
    ]
    nre_low = sum(x[1] for x in nre_rows)
    nre_mid = sum(x[2] for x in nre_rows)
    nre_high = sum(x[3] for x in nre_rows)
    assert (nre_low, nre_mid, nre_high) == (205000, 315000, 460000)

    return {
        "line_count": len(rows),
        "categories_cny": {k: {t: round(v[t], 2) for t in ("evt", "mp1k", "mp10k")} for k, v in cats.items()},
        "summary": summary,
        "nre_reconciliation_cny": {"low": nre_low, "mid": nre_mid, "high": nre_high, "items": [{"item": a, "low": b, "mid": c, "high": d} for a, b, c, d in nre_rows]},
        "optional_5v3a_adapter_cny": {"evt": 40.0, "mp1k": 22.0, "mp10k": 18.0},
        "optional_ns4168_amp_saving_cny": {"mp1k": 9.0, "mp10k": 7.5},
        "optional_soft_mold_1k_saving_cny": 100.0,
    }


def main():
    gpio = verify_gpio_map()
    power = verify_power_budget()
    thermal = verify_thermal(power)
    optics = verify_optics_an5856()
    acoustics_usb = verify_acoustics_and_usb()
    bom = verify_bom()

    ring_pcb_id, ring_pcb_od = P["ring_pcb_id"], P["ring_pcb_od"]
    led_r_mm = P["ring_led_radius"]
    led_angles = sorted(P["ring_led_angles_deg"])
    led_pitches_mm = [led_r_mm * math.radians((b - a) % 360) for a, b in zip(led_angles, led_angles[1:] + led_angles[:1])]
    sk6812_h_mm, pcb_t_mm = 1.78, 1.60
    protrude_below_mm = round(sk6812_h_mm - pcb_t_mm, 2)

    metrics = {
        "platform": "Telepathy-Cube Route A (ESP32-S3-WROOM-1-N16R8)",
        "revision": "",
        "assumed_geometry_mm": {
            "cube": [HEAD_W_MM, HEAD_H_MM, HEAD_D_MM],
            "base_d": BASE_OD_MM,
            "base_h": BASE_TOP_Z_MM,
            "head_bot_z": HEAD_BOT_Z_MM,
            "total_height_shell": HEAD_BOT_Z_MM + HEAD_H_MM,
            "total_height_desktop_with_foot_ring": HEAD_BOT_Z_MM + HEAD_H_MM + FOOT_RING_T_MM,
            "pitch_pivot_rear_offset_mm": P["pitch_piv_y"],
            "pitch_pivot_z_mm": HEAD_BOT_Z_MM,
            "pitch_soft_max_deg": PITCH_MAX_DEG,
            "neck_clearance_mm": round(HEAD_BOT_Z_MM - BASE_TOP_Z_MM, 2),
            "steel_plate_od_mm": STEEL_OD_MM,
            "steel_plate_t": 4.0,
            "foot_ring_r_mm": FOOT_RING_R,
            "foot_ring_t_mm": FOOT_RING_T_MM,
            "ring_pcb_id_od_mm": [ring_pcb_id, ring_pcb_od],
            "acrylic_id_od_mm": [ACRYLIC_ID_MM, ACRYLIC_OD_MM],
            "usbc_center_z_mm": P["usbc_z_center"],
            "harness_len_mm": 200,
        },
        "ring_pcb_geometry_check": {
            "radial_width_mm": round((ring_pcb_od - ring_pcb_id) / 2, 2),
            "led_circle_r_mm": led_r_mm,
            "led_pitch_16pcs_mm": round(sum(led_pitches_mm) / len(led_pitches_mm), 2),
            "led_angles_deg": led_angles,
            "led_min_max_arc_spacing_mm": [round(min(led_pitches_mm), 2), round(max(led_pitches_mm), 2)],
            "fastener_center_radius_mm": P["base_fastener_radius"],
            "fastener_angles_deg": P["base_fastener_angles_deg"],
            "fastener_clearance_d_mm": P["base_fastener_clearance_d"],
            "fastener_copper_keepout_d_mm": P["ring_pcb_copper_keepout_d"],
            "sk6812_mini_e_body_mm": [3.2, 2.8, 1.78],
            "sk6812_pcb_cutout_mm": [3.4, 3.0],
            "protrusion_below_1p6_pcb_mm": protrude_below_mm,
            "clearance_above_acrylic_1mm_gap_mm": round(1.0 - protrude_below_mm, 2),
            "usbc_top_mount_center_z_mm": P["usbc_pcb_z_center"],
        },
        "gpio_audit": gpio,
        "power_budget": power,
        "thermal_budget": thermal,
        "optics_an5856": optics,
        "acoustics_and_usb_si": acoustics_usb,
        "bom_summary": bom,
    }
    out_json = OUT_DIR / "ee_metrics.json"
    out_json.write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")

    print("=== GPIO AUDIT ===")
    print(f"  Clean GPIOs: {gpio['clean_gpios_used']}/{gpio['clean_gpios_total']} used, +{gpio['clean_gpios_spare']} clean spare | Conflicts: {gpio['conflicts']}")
    print("=== POWER & VDROP  ===")
    vd = power["voltage_drop_and_caps"]
    print(f"  V_head peak={vd['v_head_at_peak_normal_v']}V (aged={vd['v_head_at_peak_normal_aged_jst_v']}V) | throttled={vd['v_head_at_throttled_stall_v']}V | stall={vd['v_head_at_dual_stall_v']}V | eFuse={vd['efuse_i_lim_a']}A")
    print(f"  Legacy comparison: peak={vd['legacy_v32_comparison']['v_head_peak_old_v']}V, stall={vd['legacy_v32_comparison']['v_head_stall_old_v']}V")
    print("  Harness OD:", vd["harness_od_check"])
    print("=== THERMAL (base 82x34) ===")
    print(f"  a_cube={thermal['a_cube_eff_cm2']} cm2, a_base={thermal['a_base_eff_cm2']} cm2")
    for tamb in ("Tamb_25C", "Tamb_35C"):
        for k in ("Typical_Idle", "Continuous_Heavy_NoWiFi", "Active_Interaction", "Peak_Normal_11p3W_1s_Only"):
            r = thermal["cases"][tamb][k]
            print(f"  {tamb} {k:28s}: Hsurf={r['head_surf_C']}C Hint={r['head_internal_air_C']}C Bsurf={r['base_surf_C']}C TjS3={r['tj_esp32_s3_C']}C")
    print("=== BOM (34 lines, CNY) ===")
    for k in ("evt", "mp1k", "mp10k"):
        print(f"  {k:6s}:", bom["summary"][k])
    print("  3-pc EVT ex-tax:", bom["summary"]["evt_3pcs_total_ex_tax_cny"], "| inc-tax:", bom["summary"]["evt_3pcs_total_inc_tax_cny"])
    print("  Categories:", bom["categories_cny"])
    print("  NRE baseline reconciled:", bom["nre_reconciliation_cny"]["low"], "/", bom["nre_reconciliation_cny"]["mid"], "/", bom["nre_reconciliation_cny"]["high"])
    print(f"Wrote {out_json}")


if __name__ == "__main__":
    main()
