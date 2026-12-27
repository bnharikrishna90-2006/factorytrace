"""Tests for HMAC-SHA256 operator pseudonymization and 90-day retention purge."""

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from simulator.privacy import hash_operator_id, purge_expired_operator_refs
from simulator.runner import build_database


def test_hmac_deterministic_and_secret_dependent():
    a = hash_operator_id("OP-1001", secret="secret-one")
    b = hash_operator_id("OP-1001", secret="secret-one")
    c = hash_operator_id("OP-1001", secret="secret-two")
    assert a == b
    assert a != c
    assert a.startswith("op_")
    assert "OP-1001" not in a


def test_retention_purge_nullifies_only_expired_and_logs(tmp_path: Path):
    db = tmp_path / "ft.db"
    build_database(db, target_events=2000, seed=20261227)
    conn = sqlite3.connect(str(db))
    expired_before = conn.execute(
        "SELECT COUNT(*) FROM test_results WHERE operator_ref IS NOT NULL AND tested_at < '2026-09-28T00:00:00Z'"
    ).fetchone()[0]
    assert expired_before > 0

    purged = purge_expired_operator_refs(
        conn,
        retention_days=90,
        reference_now=datetime(2026, 12, 27, 0, 0, 0, tzinfo=timezone.utc),
    )
    assert purged == expired_before

    recent_remaining = conn.execute(
        "SELECT COUNT(*) FROM test_results WHERE operator_ref IS NOT NULL AND tested_at >= '2026-11-30T00:00:00Z'"
    ).fetchone()[0]
    assert recent_remaining > 0

    audit = conn.execute(
        "SELECT action, details FROM audit_log WHERE action='PURGE_OPERATOR_REFS'"
    ).fetchone()
    assert audit is not None
    assert str(purged) in audit[1]
    conn.close()
