"""Tests verifying SQL analysis queries isolate all 3 hidden faults & zero duplicates."""

import sqlite3
from pathlib import Path

from simulator.runner import build_database


def test_sql_queries_isolate_all_three_faults(tmp_path: Path):
    db = tmp_path / "ft.db"
    build_database(db, target_events=40000, seed=20261227)
    conn = sqlite3.connect(str(db))

    # Zero duplicate event_ids
    dups = conn.execute("SELECT COUNT(*) FROM (SELECT event_id FROM test_results GROUP BY event_id HAVING COUNT(*) > 1)").fetchone()[0]
    assert dups == 0

    # Fault #1: BATCH-VLT-2026-042 tops battery_discharge_mah failure rate
    top_batch = conn.execute(
        """
        SELECT d.batch_id, 100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*) AS pct
        FROM test_results t JOIN devices d ON d.serial_no=t.serial_no
        WHERE t.test_name='battery_discharge_mah' AND t.tested_at >= '2026-11-30T00:00:00Z'
        GROUP BY d.batch_id ORDER BY pct DESC LIMIT 1
        """
    ).fetchone()
    assert top_batch[0] == "BATCH-VLT-2026-042"
    assert top_batch[1] > 10.0

    # Fault #2: fw-2.4.1-rc tops ble_pairing_ms failure rate
    top_fw = conn.execute(
        """
        SELECT firmware_version, 100.0 * SUM(CASE WHEN result='FAIL' THEN 1 ELSE 0 END) / COUNT(*) AS pct
        FROM test_results WHERE test_name='ble_pairing_ms' AND tested_at >= '2026-11-30T00:00:00Z'
        GROUP BY firmware_version ORDER BY pct DESC LIMIT 1
        """
    ).fetchone()
    assert top_fw[0] == "fw-2.4.1-rc"
    assert top_fw[1] > 10.0

    # Fault #3: ST-C2-04 tops audio_mic_snr_db failure rate on C-L2
    top_st = conn.execute(
        """
        SELECT t.station_id, 100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*) AS pct
        FROM test_results t JOIN devices d ON d.serial_no=t.serial_no
        WHERE d.line_id='C-L2' AND t.test_name='audio_mic_snr_db' AND t.tested_at >= '2026-11-30T00:00:00Z'
        GROUP BY t.station_id ORDER BY pct DESC LIMIT 1
        """
    ).fetchone()
    assert top_st[0] == "ST-C2-04"
    assert top_st[1] > 15.0

    conn.close()
