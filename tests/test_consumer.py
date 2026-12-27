"""Tests for consumer validation, DLQ routing, HMAC archival, and crash-safe replay."""

import json
import sqlite3
from pathlib import Path

import pytest

from consumer.pipeline import SimulatedConsumerCrash, process_batch
from consumer.validator import validate_event
from simulator.runner import build_database


def test_validator_rejects_malformed_events():
    assert validate_event("{broken")[1] == "CORRUPT_JSON_FRAME"
    assert validate_event({"event_id": "EVT-001", "serial_no": "", "station_id": "ST-A1-01", "test_name": "battery_discharge_mah", "result": "PASS", "measured_value": 3900, "firmware_version": "fw-2.3.8", "tested_at": "2026-12-20T00:00:00Z"})[1] == "MISSING_SERIAL_NO"
    assert validate_event({"event_id": "EVT-002", "serial_no": "FT26-0000001", "station_id": "ST-A1-01", "test_name": "battery_discharge_mah", "result": "PASS", "measured_value": -12.0, "firmware_version": "fw-2.3.8", "tested_at": "2026-12-20T00:00:00Z"})[1] == "NEGATIVE_MEASURED_VALUE"
    assert validate_event({"event_id": "EVT-003", "serial_no": "FT26-0000001", "station_id": "ST-A1-01", "test_name": "battery_discharge_mah", "result": "MAYBE", "measured_value": 3900, "firmware_version": "fw-2.3.8", "tested_at": "2026-12-20T00:00:00Z"})[1] == "INVALID_RESULT_ENUM"
    assert validate_event({"event_id": "EVT-004", "serial_no": "FT26-0000001", "station_id": "ST-A1-01", "test_name": "unknown_test", "result": "PASS", "measured_value": 1.0, "firmware_version": "fw-2.3.8", "tested_at": "2026-12-20T00:00:00Z"})[1] == "UNKNOWN_TEST_NAME"
    assert validate_event({"event_id": "EVT-005", "serial_no": "FT26-0000001", "station_id": "ST-A1-01", "test_name": "battery_discharge_mah", "result": "PASS", "measured_value": 3900, "firmware_version": "fw-2.3.8", "tested_at": "not-a-date"})[1] == "UNPARSEABLE_TIMESTAMP"


def test_crash_and_replay_zero_loss_zero_duplicates(tmp_path: Path):
    db = tmp_path / "ft.db"
    build_database(db, target_events=1000, seed=7)
    conn = sqlite3.connect(str(db))
    existing_sn = conn.execute("SELECT serial_no FROM devices LIMIT 1").fetchone()[0]
    base_count = conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0]

    batch = [
        (100, json.dumps({
            "event_id": "EVT-REPLAY-001",
            "serial_no": existing_sn,
            "station_id": "ST-B3-01",
            "test_name": "battery_discharge_mah",
            "result": "FAIL",
            "measured_value": 3420.5,
            "firmware_version": "fw-2.3.8",
            "operator_id": "OP-1009",
            "tested_at": "2026-12-20T10:00:00Z",
        })),
        (101, "{corrupt json"),
        (102, json.dumps({
            "event_id": "EVT-REPLAY-002",
            "serial_no": existing_sn,
            "station_id": "ST-B3-01",
            "test_name": "thermal_impedance_c",
            "result": "PASS",
            "measured_value": 35.2,
            "firmware_version": "fw-2.3.8",
            "operator_id": "OP-1009",
            "tested_at": "2026-12-20T10:02:00Z",
        })),
    ]
    committed = []
    obj_dir = tmp_path / "object_store"

    # Attempt 1: simulate crash AFTER DB insert, BEFORE offset commit
    with pytest.raises(SimulatedConsumerCrash):
        process_batch(batch, conn, obj_dir, "b1", committed.append, crash_before_commit=True)
    assert committed == []
    assert conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0] == base_count + 2

    # Ensure raw object store file contains HMAC ref only (never raw OP-1009)
    raw_files = list(obj_dir.rglob("*.jsonl"))
    assert len(raw_files) == 1
    assert "OP-1009" not in raw_files[0].read_text(encoding="utf-8")
    assert "op_" in raw_files[0].read_text(encoding="utf-8")

    # Attempt 2: restart & replay exact same offsets -> 0 new rows, 2 duplicates ignored, 1 DLQ, offset committed!
    outcome = process_batch(batch, conn, obj_dir, "b1_retry", committed.append, crash_before_commit=False)
    assert outcome.inserted == 0
    assert outcome.duplicates == 2
    assert outcome.dlq_routed == 1
    assert committed == [103]
    assert conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0] == base_count + 2
    conn.close()
