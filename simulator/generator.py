"""Fast, deterministic synthetic manufacturing event generator using NumPy."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Dict, List, Tuple

import numpy as np

from .config import (
    BATCH_IDS,
    DEFAULT_EVENTS,
    DEFAULT_SEED,
    FACTORIES,
    FIRMWARE_VERSIONS,
    LINE_IDS,
    LINE_STATIONS,
    LINES,
    OPERATOR_BADGES,
    SEED_TICKETS,
    TEST_NAMES,
    TEST_SPECS,
    WINDOW_DAYS,
    WINDOW_START,
)
from .privacy import hash_operator_id

# Precomputed day offset strings for fast ISO timestamp formatting
_START_DT = datetime.strptime(WINDOW_START, "%Y-%m-%d").replace(tzinfo=timezone.utc)
_DAY_STRS = [(_START_DT + timedelta(days=d)).strftime("%Y-%m-%d") for d in range(WINDOW_DAYS)]
_DAY_START_EPOCH = int(_START_DT.timestamp())

# Index constants
_B_VLT = BATCH_IDS.index("BATCH-VLT-2026-042")
_B_NXP_NEW = BATCH_IDS.index("BATCH-NXP-2026-043")
_L_BL3 = LINE_IDS.index("B-L3")
_L_AL2 = LINE_IDS.index("A-L2")
_L_CL1 = LINE_IDS.index("C-L1")
_L_CL2 = LINE_IDS.index("C-L2")
_FW_238 = 0
_FW_240 = 1
_FW_241 = 2


def _epoch_to_iso_array(epochs: np.ndarray) -> List[str]:
    # Fast vectorized formatting via integer arithmetic (always UTC Z)
    day_idx = (epochs - _DAY_START_EPOCH) // 86400
    sec_in_day = (epochs - _DAY_START_EPOCH) % 86400
    hours = sec_in_day // 3600
    mins = (sec_in_day % 3600) // 60
    secs = sec_in_day % 60
    # Clamp day strings for archived or late timestamps
    out: List[str] = []
    for di, hh, mm, ss in zip(day_idx.tolist(), hours.tolist(), mins.tolist(), secs.tolist()):
        if 0 <= di < WINDOW_DAYS:
            ds = _DAY_STRS[di]
        else:
            ds = (_START_DT + timedelta(days=int(di))).strftime("%Y-%m-%d")
        out.append(f"{ds}T{hh:02d}:{mm:02d}:{ss:02d}Z")
    return out


def generate_dataset(
    target_events: int = DEFAULT_EVENTS,
    seed: int = DEFAULT_SEED,
    include_archived_retention_rows: int = 80,
) -> Dict[str, object]:
    """Generate deterministic devices, test_results, stream quality stats & DLQ samples.

    All operator IDs are HMAC-SHA256 pseudonymized BEFORE leaving this function.
    """
    rng = np.random.default_rng(seed)
    n_tests = len(TEST_NAMES)  # 5

    # Size devices so primary (n_devices * 5) + retests ~= target_events (retest rate ~0.7% globally)
    estimated_retest_factor = 1.007
    n_devices = max(100, int(target_events / (n_tests * estimated_retest_factor)))

    # 1. Assign device build day (0..27), with slightly higher volume mid-week
    day_weights = np.ones(WINDOW_DAYS, dtype=np.float64)
    for d in range(WINDOW_DAYS):
        # Slight weekend dip for realism
        dow = (_START_DT + timedelta(days=d)).weekday()
        if dow >= 5:
            day_weights[d] = 0.78
    day_probs = day_weights / day_weights.sum()
    dev_day = rng.choice(WINDOW_DAYS, size=n_devices, p=day_probs)
    dev_sec = rng.integers(0, 86400, size=n_devices)
    dev_epoch = _DAY_START_EPOCH + dev_day * 86400 + dev_sec

    # 2. Assign line (slight extra capacity on Bengaluru B-L3 & Cork C-L2)
    line_probs = np.array([0.095, 0.095, 0.085, 0.095, 0.095, 0.135, 0.085, 0.09, 0.13, 0.095])
    line_probs /= line_probs.sum()
    dev_line = rng.choice(len(LINE_IDS), size=n_devices, p=line_probs)

    # 3. Assign batch — BATCH-VLT-2026-042 arrives Dec 12 (day index 12) and concentrates on B-L3 (65%), A-L2 (25%), C-L1 (10%)
    dev_batch = rng.integers(0, 4, size=n_devices)  # baseline healthy batches 0..3
    post_dec12 = dev_day >= 12
    u_batch = rng.random(n_devices)

    # After Dec 14 (day 14), B-L3 receives significant VoltCore + healthy Novacell backup batch
    bl3_post = (dev_day >= 14) & (dev_line == _L_BL3)
    dev_batch = np.where(bl3_post & (u_batch < 0.44), _B_VLT, dev_batch)
    dev_batch = np.where(bl3_post & (u_batch >= 0.44) & (u_batch < 0.76), _B_NXP_NEW, dev_batch)

    # Spillover on A-L2 and C-L1 to confirm batch defect transcends factory/line
    al2_post = (dev_day >= 14) & (dev_line == _L_AL2)
    dev_batch = np.where(al2_post & (u_batch < 0.24), _B_VLT, dev_batch)
    dev_batch = np.where(al2_post & (u_batch >= 0.24) & (u_batch < 0.45), _B_NXP_NEW, dev_batch)

    cl1_post = (dev_day >= 14) & (dev_line == _L_CL1)
    dev_batch = np.where(cl1_post & (u_batch < 0.12), _B_VLT, dev_batch)

    # Other lines get healthy Novacell backup batch post Dec 12
    other_post = post_dec12 & (dev_line != _L_BL3) & (dev_line != _L_AL2) & (dev_line != _L_CL1)
    dev_batch = np.where(other_post & (u_batch < 0.28), _B_NXP_NEW, dev_batch)

    # 4. Firmware rollout: fw-2.3.8 baseline, fw-2.4.0 progressive, fw-2.4.1-rc canary starting Dec 17 (day 17)
    u_fw = rng.random(n_devices)
    dev_fw = np.where(dev_day < 10, _FW_238, np.where(u_fw < 0.55, _FW_238, _FW_240))
    post_dec17 = dev_day >= 17
    # Global progressive rollout across all factories/suppliers (34% share)
    dev_fw = np.where(post_dec17 & (u_fw >= 0.66), _FW_241, dev_fw)

    # 5. Pre-hash operator badges via HMAC-SHA256 (raw badge IDs discarded immediately)
    hashed_ops = np.array([hash_operator_id(badge) for badge in OPERATOR_BADGES])
    dev_op_idx = rng.integers(0, len(hashed_ops), size=n_devices)

    # 6. Station assignments (0..3 per line)
    dev_station_slot = rng.integers(0, 4, size=n_devices)

    # Serial numbers: FT26-XXXXXXX (deterministic)
    serials = [f"FT26-{i:07d}" for i in range(1, n_devices + 1)]
    device_built_iso = _epoch_to_iso_array(dev_epoch - rng.integers(300, 7200, size=n_devices))

    # Build primary test_results arrays (5 tests per device)
    # Using vectorized Gaussian draws + exact injected failure mechanisms
    is_bad_batch = (dev_batch == _B_VLT) & (dev_day >= 14)
    is_bad_fw = (dev_fw == _FW_241) & (dev_day >= 17)
    is_bad_station = (dev_line == _L_CL2) & (dev_station_slot == 3) & (dev_day >= 11)

    all_event_ids: List[str] = []
    all_serials: List[str] = []
    all_stations: List[str] = []
    all_test_names: List[str] = []
    all_results: List[str] = []
    all_values: List[float] = []
    all_fw: List[str] = []
    all_ops: List[str] = []
    all_tested_epoch: List[np.ndarray] = []
    all_is_retest: List[np.ndarray] = []

    # Flat station lookup table (10 * 4 = 40)
    flat_stations = np.array([st for lid in LINE_IDS for st in LINE_STATIONS[lid]])
    primary_station_flat = dev_line * 4 + dev_station_slot

    # Store failed device indices per test to build realistic retest recovery events
    retest_records: List[Tuple[np.ndarray, int, np.ndarray, np.ndarray]] = []
    serial_arr = np.array(serials)
    fw_arr = np.array(FIRMWARE_VERSIONS)

    # Slight late-event rate (~2.0%)
    total_primary = n_devices * n_tests

    for ti, test_name in enumerate(TEST_NAMES):
        spec = TEST_SPECS[test_name]
        vals = rng.normal(spec["nominal"], spec["std"], size=n_devices)
        # Small random baseline anomalies (~1.4%–1.8%)
        base_anom = rng.random(n_devices) < 0.015

        if test_name == "battery_discharge_mah":
            vals = np.where(base_anom, vals - rng.uniform(260, 480, size=n_devices), vals)
            # Hidden Fault #1: VoltCore bad supplier batch
            fault_hit = is_bad_batch & (rng.random(n_devices) < 0.25)
            vals = np.where(fault_hit, vals - rng.uniform(340, 620, size=n_devices), vals)
            vals = np.clip(vals, 2100.0, 4450.0)
            fails = vals < spec["threshold"]
        elif test_name == "thermal_impedance_c":
            vals = np.where(base_anom, vals + rng.uniform(6.5, 11.5, size=n_devices), vals)
            # Hidden Fault #1 secondary signature
            fault_hit = is_bad_batch & (rng.random(n_devices) < 0.14)
            vals = np.where(fault_hit, vals + rng.uniform(7.5, 13.0, size=n_devices), vals)
            vals = np.clip(vals, 24.0, 62.0)
            fails = vals > spec["threshold"]
        elif test_name == "ble_pairing_ms":
            vals = np.where(base_anom, vals + rng.uniform(290, 560, size=n_devices), vals)
            # Hidden Fault #2: fw-2.4.1-rc global BLE regression
            fault_hit = is_bad_fw & (rng.random(n_devices) < 0.17)
            vals = np.where(fault_hit, vals + rng.uniform(380, 740, size=n_devices), vals)
            vals = np.clip(vals, 90.0, 1850.0)
            fails = vals > spec["threshold"]
        elif test_name == "audio_mic_snr_db":
            vals = np.where(base_anom, vals - rng.uniform(7.0, 12.0, size=n_devices), vals)
            # Hidden Fault #3: ST-C2-04 miscalibrated acoustic chamber (-7.2 dB shift!)
            vals = np.where(is_bad_station, vals - rng.normal(7.2, 1.4, size=n_devices), vals)
            vals = np.clip(vals, 34.0, 79.0)
            fails = vals < spec["threshold"]
        else:  # display_luminance_nits
            vals = np.where(base_anom, vals - rng.uniform(110, 175, size=n_devices), vals)
            # Mild secondary drift on ST-C2-04 optical sensor
            opt_hit = is_bad_station & (rng.random(n_devices) < 0.11)
            vals = np.where(opt_hit, vals - rng.uniform(115, 170, size=n_devices), vals)
            vals = np.clip(vals, 260.0, 760.0)
            fails = vals < spec["threshold"]

        t_epoch = dev_epoch + ti * 75 + rng.integers(0, 45, size=n_devices)
        vals_round = np.round(vals, 2)

        # Pick devices for retest: ~88% on ST-C2-04 failures (retested on sibling station), ~28% elsewhere
        fail_idx = np.flatnonzero(fails)
        if fail_idx.size > 0:
            is_c204_fail = is_bad_station[fail_idx]
            p_retest = np.where(is_c204_fail, 0.88, 0.28)
            keep_retest = fail_idx[rng.random(fail_idx.size) < p_retest]
            if keep_retest.size > 0:
                # Sibling station for ST-C2-04 failures -> 0, 1, or 2 (NEVER 3)
                old_slot = dev_station_slot[keep_retest]
                alt_slot = (old_slot + rng.integers(1, 4, size=keep_retest.size)) % 4
                new_station_flat = dev_line[keep_retest] * 4 + alt_slot
                retest_records.append((keep_retest, ti, new_station_flat, t_epoch[keep_retest]))

        all_tested_epoch.append(t_epoch)
        all_is_retest.append(np.zeros(n_devices, dtype=np.int8))
        all_serials.extend(serials)
        all_stations.extend(flat_stations[primary_station_flat].tolist())
        all_test_names.extend([test_name] * n_devices)
        all_results.extend(np.where(fails, "FAIL", "PASS").tolist())
        all_values.extend(vals_round.tolist())
        all_fw.extend(fw_arr[dev_fw].tolist())
        all_ops.extend(hashed_ops[dev_op_idx].tolist())
        start_eid = ti * n_devices + 1
        all_event_ids.extend([f"EVT-{eid:08d}" for eid in range(start_eid, start_eid + n_devices)])

    # Generate retest events
    next_eid = total_primary + 1
    retest_count = 0
    for keep_idx, ti, new_station_flat, prev_epoch in retest_records:
        test_name = TEST_NAMES[ti]
        spec = TEST_SPECS[test_name]
        k = keep_idx.size
        retest_count += k

        # Devices with REAL hardware/firmware faults mostly FAIL retest too;
        # devices that only failed due to miscalibrated ST-C2-04 PASS ~92% on sibling station!
        real_batch_fault = (dev_batch[keep_idx] == _B_VLT) & (dev_day[keep_idx] >= 14) & (
            test_name in ("battery_discharge_mah", "thermal_impedance_c")
        )
        real_fw_fault = (dev_fw[keep_idx] == _FW_241) & (dev_day[keep_idx] >= 17) & (
            test_name == "ble_pairing_ms"
        )
        c204_station_fault = (dev_line[keep_idx] == _L_CL2) & (dev_station_slot[keep_idx] == 3) & (dev_day[keep_idx] >= 11)

        r_vals = rng.normal(spec["nominal"], spec["std"] * 0.85, size=k)
        # Apply true failure probability on retest
        p_still_fail = np.where(
            real_batch_fault | real_fw_fault,
            0.78,
            np.where(c204_station_fault, 0.05, 0.14),
        )
        still_fail = rng.random(k) < p_still_fail

        if spec["direction"] == "low":
            lo = 1.5 if test_name == "audio_mic_snr_db" else (18.0 if test_name == "display_luminance_nits" else 35.0)
            hi = 8.5 if test_name == "audio_mic_snr_db" else (95.0 if test_name == "display_luminance_nits" else 220.0)
            r_vals = np.where(still_fail, spec["threshold"] - rng.uniform(lo, hi, size=k), np.maximum(r_vals, spec["threshold"] + 3.0))
            r_fails = r_vals < spec["threshold"]
        else:
            lo = 1.5 if test_name == "thermal_impedance_c" else 80.0
            hi = 11.0 if test_name == "thermal_impedance_c" else 420.0
            r_vals = np.where(still_fail, spec["threshold"] + rng.uniform(lo, hi, size=k), np.minimum(r_vals, spec["threshold"] - 2.0))
            r_fails = r_vals > spec["threshold"]

        r_vals = np.clip(np.round(r_vals, 2), 1.0, 4500.0)
        r_epoch = prev_epoch + rng.integers(420, 2700, size=k)

        all_tested_epoch.append(r_epoch)
        all_is_retest.append(np.ones(k, dtype=np.int8))
        all_serials.extend(serial_arr[keep_idx].tolist())
        all_stations.extend(flat_stations[new_station_flat].tolist())
        all_test_names.extend([test_name] * k)
        all_results.extend(np.where(r_fails, "FAIL", "PASS").tolist())
        all_values.extend(r_vals.tolist())
        all_fw.extend(fw_arr[dev_fw[keep_idx]].tolist())
        all_ops.extend(hashed_ops[dev_op_idx[keep_idx]].tolist())
        all_event_ids.extend([f"EVT-{eid:08d}" for eid in range(next_eid, next_eid + k)])
        next_eid += k

    # Concatenate epoch and retest flags
    epochs_all = np.concatenate(all_tested_epoch)
    is_retest_all = np.concatenate(all_is_retest)
    n_main = len(all_event_ids)

    # Late / out-of-order flags (~2.0%)
    is_late_all = (rng.random(n_main) < 0.020).astype(np.int8)
    ingest_delay = np.where(
        is_late_all == 1,
        rng.integers(14400, 64800, size=n_main),  # 4h–18h late
        rng.integers(2, 42, size=n_main),         # 2–42s normal
    )
    ingested_epochs = epochs_all + ingest_delay

    tested_iso = _epoch_to_iso_array(epochs_all)
    ingested_iso = _epoch_to_iso_array(ingested_epochs)

    # Optional archived rows >90 days old (for real 90-day HMAC operator_ref retention purge demo)
    if include_archived_retention_rows > 0:
        arch_dt = datetime(2026, 8, 20, 10, 0, 0, tzinfo=timezone.utc)
        for i in range(include_archived_retention_rows):
            ts = (arch_dt + timedelta(minutes=i * 15)).strftime("%Y-%m-%dT%H:%M:%SZ")
            ing = (arch_dt + timedelta(minutes=i * 15, seconds=12)).strftime("%Y-%m-%dT%H:%M:%SZ")
            all_event_ids.append(f"EVT-ARCH-{i + 1:04d}")
            all_serials.append(serials[i % len(serials)])
            all_stations.append("ST-A1-01")
            all_test_names.append("battery_discharge_mah")
            all_results.append("PASS")
            all_values.append(round(float(rng.normal(3950, 60)), 2))
            all_fw.append("fw-2.3.8")
            all_ops.append(str(hashed_ops[i % len(hashed_ops)]))
            tested_iso.append(ts)
            ingested_iso.append(ing)
        is_retest_all = np.concatenate([is_retest_all, np.zeros(include_archived_retention_rows, dtype=np.int8)])
        is_late_all = np.concatenate([is_late_all, np.zeros(include_archived_retention_rows, dtype=np.int8)])

    # Deterministic stream quality counters (mirrors Kafka replay/DLQ producer injections)
    total_unique = len(all_event_ids)
    duplicate_injected = int(round(total_unique * 0.015))
    malformed_injected = int(round(total_unique * 0.004))

    dlq_samples = [
        {"offset": 104218, "reason": "NEGATIVE_MEASURED_VALUE", "payload": {"event_id": "EVT-BAD-001", "serial_no": "FT26-0001842", "test_name": "battery_discharge_mah", "measured_value": -412.5, "result": "FAIL"}, "topic": "factory.test-results.dlq"},
        {"offset": 108934, "reason": "MISSING_SERIAL_NO", "payload": {"event_id": "EVT-BAD-002", "station_id": "ST-B3-02", "test_name": "thermal_impedance_c", "measured_value": 36.1, "result": "PASS"}, "topic": "factory.test-results.dlq"},
        {"offset": 115201, "reason": "INVALID_RESULT_ENUM", "payload": {"event_id": "EVT-BAD-003", "serial_no": "FT26-0019204", "test_name": "ble_pairing_ms", "measured_value": 284.0, "result": "MAYBE"}, "topic": "factory.test-results.dlq"},
        {"offset": 122876, "reason": "UNPARSEABLE_TIMESTAMP", "payload": {"event_id": "EVT-BAD-004", "serial_no": "FT26-0044112", "test_name": "audio_mic_snr_db", "measured_value": 65.4, "tested_at": "2026-13-45T99:00:00Z"}, "topic": "factory.test-results.dlq"},
        {"offset": 129510, "reason": "UNKNOWN_TEST_NAME", "payload": {"event_id": "EVT-BAD-005", "serial_no": "FT26-0058821", "test_name": "gps_flux_capacitor", "measured_value": 12.0, "result": "PASS"}, "topic": "factory.test-results.dlq"},
        {"offset": 136404, "reason": "CORRUPT_JSON_FRAME", "payload": "{event_id: 'EVT-BAD-006', broken", "topic": "factory.test-results.dlq"},
    ]

    devices_rows = list(
        zip(
            serials,
            [LINE_IDS[int(x)] for x in dev_line.tolist()],
            [BATCH_IDS[int(x)] for x in dev_batch.tolist()],
            device_built_iso,
        )
    )

    test_rows = list(
        zip(
            all_event_ids,
            all_serials,
            all_stations,
            all_test_names,
            all_results,
            all_values,
            all_fw,
            all_ops,
            tested_iso,
            ingested_iso,
            is_retest_all.tolist(),
            is_late_all.tolist(),
        )
    )

    return {
        "seed": seed,
        "factories": FACTORIES,
        "lines": LINES,
        "batches": [
            {"batch_id": b["batch_id"], "component_supplier": b["component_supplier"], "received_at": b["received_at"]}
            for b in __import__("simulator.config", fromlist=["BATCHES"]).BATCHES
        ],
        "devices": devices_rows,
        "test_results": test_rows,
        "tickets": SEED_TICKETS,
        "stream_meta": {
            "seed": seed,
            "unique_events_persisted": total_unique,
            "retest_events": retest_count,
            "archived_retention_rows": include_archived_retention_rows,
            "duplicates_deduplicated": duplicate_injected,
            "late_events_flagged": int(is_late_all.sum()),
            "malformed_dlq_routed": malformed_injected,
            "total_kafka_messages_seen": total_unique + duplicate_injected + malformed_injected,
            "raw_operator_ids_stored": 0,
            "dlq_samples": dlq_samples,
        },
    }
