"""Tests for MCP server read-only safety, validation, audit logging & 5 tools."""

import sqlite3
from pathlib import Path

from mcp_server.db import open_readonly_sqlite
from mcp_server.tools import FactoryTraceMCPTools
from simulator.runner import build_database


def test_readonly_connection_blocks_writes(tmp_path: Path):
    db = tmp_path / "ft.db"
    build_database(db, target_events=1000, seed=9)
    ro = open_readonly_sqlite(db)
    try:
        ro.execute("DELETE FROM test_results")
        assert False, "Read-only connection unexpectedly permitted DELETE"
    except sqlite3.OperationalError:
        pass
    finally:
        ro.close()


def test_all_five_mcp_tools_and_bad_input_errors(tmp_path: Path):
    db = tmp_path / "ft.db"
    build_database(db, target_events=5000, seed=20261227)
    tools = FactoryTraceMCPTools(db, actor="pytest-mcp")

    # 1. get_device_history (valid + invalid)
    good_dev = tools.get_device_history("FT26-0000001")
    assert good_dev["ok"] is True
    assert len(good_dev["events"]) >= 5
    bad_dev = tools.get_device_history("'; DROP TABLE devices;--")
    assert bad_dev["ok"] is False

    # 2. get_failure_rate (valid + bad date)
    fr = tools.get_failure_rate(factory="FAC-B", line="B-L3", from_date="2026-12-14", to_date="2026-12-27")
    assert fr["ok"] is True
    assert fr["summary"]["total_tests"] > 0
    bad_fr = tools.get_failure_rate(from_date="2026-12-27", to_date="2026-12-01")
    assert bad_fr["ok"] is False

    # 3. compare_batches (valid + unknown test)
    cmp_ok = tools.compare_batches("battery_discharge_mah")
    assert cmp_ok["ok"] is True
    assert len(cmp_ok["batches"]) >= 5
    assert tools.compare_batches("not_a_real_test")["ok"] is False

    # 4. search_tickets
    st = tools.search_tickets("Line 3")
    assert st["ok"] is True
    assert any(t["ticket_id"] == "TKT-1001" for t in st["tickets"])
    assert tools.search_tickets("")["ok"] is False

    # 5. save_rca_draft (writes draft only, refuses CLOSED ticket)
    saved = tools.save_rca_draft("TKT-1001", "Evidence confirms BATCH-VLT-2026-042 drives battery spike on B-L3.")
    assert saved["ok"] is True
    assert saved["approval_status"] == "DRAFT"
    assert saved["status"] == "PENDING_APPROVAL"
    closed = tools.save_rca_draft("TKT-1006", "Trying to overwrite a closed ticket draft must fail cleanly.")
    assert closed["ok"] is False

    # Confirm every call logged in audit_log
    conn = sqlite3.connect(str(db))
    cnt = conn.execute("SELECT COUNT(*) FROM audit_log WHERE actor='pytest-mcp'").fetchone()[0]
    conn.close()
    assert cnt >= 9
