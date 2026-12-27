"""Exact 5 roadmap MCP tools with strict validation, read-only SQL, and audit logging.

Tools:
1. get_device_history(serial_no)
2. get_failure_rate(factory, line, from_date, to_date)
3. compare_batches(test_name)
4. search_tickets(text)
5. save_rca_draft(ticket_id, text)  -- the ONLY tool that writes, and ONLY drafts.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

from simulator.config import TEST_NAMES

from .db import log_mcp_call, open_readonly_sqlite, open_write_sqlite

_SERIAL_RE = re.compile(r"^[A-Z0-9][A-Z0-9\-]{2,31}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TICKET_RE = re.compile(r"^TKT-\d{4,8}$")


def _error(tool: str, message: str) -> Dict[str, Any]:
    return {"ok": False, "tool": tool, "error": message}


class FactoryTraceMCPTools:
    """Parameterized, audited tool suite usable directly by the AI agent or FastMCP."""

    def __init__(self, db_path: Path, actor: str = "mcp-agent") -> None:
        self.db_path = Path(db_path)
        self.actor = actor

    def get_device_history(self, serial_no: str) -> Dict[str, Any]:
        tool = "get_device_history"
        sn = (serial_no or "").strip().upper()
        if not _SERIAL_RE.match(sn):
            log_mcp_call(self.db_path, self.actor, tool, {"serial_no": serial_no}, status="INVALID_INPUT")
            return _error(tool, f"Invalid serial_no format: {serial_no!r}. Expected e.g. 'FT26-0000123'.")

        conn = open_readonly_sqlite(self.db_path)
        try:
            dev = conn.execute(
                """
                SELECT d.serial_no, d.line_id, l.factory_id, d.batch_id, b.component_supplier, d.built_at
                FROM devices d
                JOIN lines l ON l.line_id = d.line_id
                JOIN batches b ON b.batch_id = d.batch_id
                WHERE d.serial_no = ?
                """,
                (sn,),
            ).fetchone()
            if dev is None:
                log_mcp_call(self.db_path, self.actor, tool, {"serial_no": sn}, status="NOT_FOUND")
                return _error(tool, f"Device {sn!r} not found.")

            events = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT event_id, station_id, test_name, result, measured_value,
                           firmware_version, operator_ref, tested_at, is_retest, is_late
                    FROM test_results
                    WHERE serial_no = ?
                    ORDER BY tested_at ASC, is_retest ASC
                    """,
                    (sn,),
                ).fetchall()
            ]
        finally:
            conn.close()

        log_mcp_call(self.db_path, self.actor, tool, {"serial_no": sn}, status="OK")
        return {"ok": True, "tool": tool, "device": dict(dev), "events": events}

    def get_failure_rate(
        self,
        factory: Optional[str] = None,
        line: Optional[str] = None,
        from_date: Optional[str] = None,
        to_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        tool = "get_failure_rate"
        params: Dict[str, Any] = {
            "factory": factory,
            "line": line,
            "from_date": from_date,
            "to_date": to_date,
        }
        for key, dval in (("from_date", from_date), ("to_date", to_date)):
            if dval is not None:
                if not _DATE_RE.match(dval):
                    log_mcp_call(self.db_path, self.actor, tool, params, status="INVALID_INPUT")
                    return _error(tool, f"Invalid {key}: {dval!r}. Expected YYYY-MM-DD.")
                try:
                    datetime.strptime(dval, "%Y-%m-%d")
                except ValueError:
                    log_mcp_call(self.db_path, self.actor, tool, params, status="INVALID_INPUT")
                    return _error(tool, f"Out-of-range calendar date for {key}: {dval!r}.")

        if from_date and to_date and from_date > to_date:
            log_mcp_call(self.db_path, self.actor, tool, params, status="INVALID_INPUT")
            return _error(tool, f"from_date ({from_date}) must be <= to_date ({to_date}).")

        clauses = ["t.tested_at >= '2026-11-30T00:00:00Z'"]
        sql_args: list[Any] = []
        if factory:
            clauses.append("l.factory_id = ?")
            sql_args.append(factory.strip().upper())
        if line:
            clauses.append("d.line_id = ?")
            sql_args.append(line.strip().upper())
        if from_date:
            clauses.append("t.tested_at >= ?")
            sql_args.append(f"{from_date}T00:00:00Z")
        if to_date:
            clauses.append("t.tested_at <= ?")
            sql_args.append(f"{to_date}T23:59:59Z")

        where_sql = " AND ".join(clauses)
        conn = open_readonly_sqlite(self.db_path)
        try:
            summary = dict(
                conn.execute(
                    f"""
                    SELECT
                        COUNT(*) AS total_tests,
                        SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS failed_tests,
                        ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS failure_rate_pct
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE {where_sql}
                    """,
                    sql_args,
                ).fetchone()
            )
            by_test = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT t.test_name,
                           COUNT(*) AS tests,
                           SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS fails,
                           ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS failure_rate_pct
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE {where_sql}
                    GROUP BY t.test_name
                    ORDER BY failure_rate_pct DESC
                    """,
                    sql_args,
                ).fetchall()
            ]
            by_firmware = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT t.firmware_version,
                           t.test_name,
                           COUNT(*) AS tests,
                           SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS fails,
                           ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS failure_rate_pct
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE {where_sql}
                    GROUP BY t.firmware_version, t.test_name
                    ORDER BY failure_rate_pct DESC
                    """,
                    sql_args,
                ).fetchall()
            ]
            by_station = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT d.line_id,
                           t.station_id,
                           t.test_name,
                           COUNT(*) AS tests,
                           SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS fails,
                           ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS failure_rate_pct
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE {where_sql}
                    GROUP BY d.line_id, t.station_id, t.test_name
                    ORDER BY failure_rate_pct DESC
                    LIMIT 20
                    """,
                    sql_args,
                ).fetchall()
            ]
            retest_pairs = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT f.station_id AS failed_station,
                           r.station_id AS retest_station,
                           f.test_name,
                           COUNT(*) AS retested,
                           SUM(CASE WHEN r.result='PASS' THEN 1 ELSE 0 END) AS passed_retest,
                           ROUND(100.0 * SUM(CASE WHEN r.result='PASS' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS recovery_rate_pct
                    FROM test_results f
                    JOIN test_results r
                      ON r.serial_no = f.serial_no AND r.test_name = f.test_name AND r.is_retest = 1
                    JOIN devices d ON d.serial_no = f.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE f.result='FAIL' AND f.is_retest=0
                      AND f.tested_at >= '2026-11-30T00:00:00Z'
                      {"AND l.factory_id = ?" if factory else ""}
                      {"AND d.line_id = ?" if line else ""}
                    GROUP BY f.station_id, r.station_id, f.test_name
                    HAVING COUNT(*) >= 5
                    ORDER BY recovery_rate_pct DESC, retested DESC
                    LIMIT 10
                    """,
                    ([factory.strip().upper()] if factory else []) + ([line.strip().upper()] if line else []),
                ).fetchall()
            ]
        finally:
            conn.close()

        log_mcp_call(self.db_path, self.actor, tool, params, status="OK")
        return {
            "ok": True,
            "tool": tool,
            "filters": params,
            "summary": summary,
            "by_test": by_test,
            "by_firmware": by_firmware,
            "by_station": by_station,
            "retest_recovery": retest_pairs,
        }

    def compare_batches(self, test_name: str) -> Dict[str, Any]:
        tool = "compare_batches"
        tn = (test_name or "").strip()
        if tn not in TEST_NAMES:
            log_mcp_call(self.db_path, self.actor, tool, {"test_name": test_name}, status="INVALID_INPUT")
            return _error(tool, f"Unknown test_name {test_name!r}. Valid options: {TEST_NAMES}")

        conn = open_readonly_sqlite(self.db_path)
        try:
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT
                        b.batch_id,
                        b.component_supplier,
                        COUNT(*) AS total_tests,
                        SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS failed_tests,
                        ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct,
                        ROUND(AVG(t.measured_value), 2) AS mean_value
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN batches b ON b.batch_id = d.batch_id
                    WHERE t.test_name = ? AND t.tested_at >= '2026-11-30T00:00:00Z'
                    GROUP BY b.batch_id, b.component_supplier
                    ORDER BY failure_rate_pct DESC
                    """,
                    (tn,),
                ).fetchall()
            ]
            by_line = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT
                        d.batch_id,
                        l.factory_id,
                        d.line_id,
                        COUNT(*) AS total_tests,
                        ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct
                    FROM test_results t
                    JOIN devices d ON d.serial_no = t.serial_no
                    JOIN lines l ON l.line_id = d.line_id
                    WHERE t.test_name = ? AND t.tested_at >= '2026-11-30T00:00:00Z'
                    GROUP BY d.batch_id, l.factory_id, d.line_id
                    ORDER BY failure_rate_pct DESC
                    LIMIT 15
                    """,
                    (tn,),
                ).fetchall()
            ]
        finally:
            conn.close()

        log_mcp_call(self.db_path, self.actor, tool, {"test_name": tn}, status="OK")
        return {"ok": True, "tool": tool, "test_name": tn, "batches": rows, "by_line": by_line}

    def search_tickets(self, text: str) -> Dict[str, Any]:
        tool = "search_tickets"
        query = (text or "").strip()
        if not query or len(query) > 120:
            log_mcp_call(self.db_path, self.actor, tool, {"text": text}, status="INVALID_INPUT")
            return _error(tool, "Search text must be between 1 and 120 characters.")

        pattern = f"%{query}%"
        conn = open_readonly_sqlite(self.db_path)
        try:
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT ticket_id, line_id, summary, status, root_cause, approval_status, opened_at, closed_at
                    FROM tickets
                    WHERE summary LIKE ? OR COALESCE(root_cause, '') LIKE ? OR line_id LIKE ? OR ticket_id LIKE ?
                    ORDER BY opened_at DESC
                    LIMIT 25
                    """,
                    (pattern, pattern, pattern, pattern),
                ).fetchall()
            ]
        finally:
            conn.close()

        log_mcp_call(self.db_path, self.actor, tool, {"text": query}, status="OK")
        return {"ok": True, "tool": tool, "query": query, "tickets": rows}

    def save_rca_draft(self, ticket_id: str, text: str) -> Dict[str, Any]:
        """ONLY mutating MCP tool: saves a draft RCA and sets approval_status='DRAFT'.

        Cannot approve, reject, or close a ticket — human sign-off is strictly required.
        """
        tool = "save_rca_draft"
        tid = (ticket_id or "").strip().upper()
        body = (text or "").strip()
        if not _TICKET_RE.match(tid):
            log_mcp_call(self.db_path, self.actor, tool, {"ticket_id": ticket_id}, status="INVALID_INPUT")
            return _error(tool, f"Invalid ticket_id {ticket_id!r}. Expected format 'TKT-1001'.")
        if len(body) < 15 or len(body) > 10000:
            log_mcp_call(self.db_path, self.actor, tool, {"ticket_id": tid}, status="INVALID_INPUT")
            return _error(tool, "RCA draft text must be between 15 and 10,000 characters.")

        conn = open_write_sqlite(self.db_path)
        try:
            existing = conn.execute("SELECT ticket_id, status FROM tickets WHERE ticket_id = ?", (tid,)).fetchone()
            if existing is None:
                log_mcp_call(self.db_path, self.actor, tool, {"ticket_id": tid}, status="NOT_FOUND")
                return _error(tool, f"Ticket {tid!r} does not exist.")
            if existing["status"] == "CLOSED":
                log_mcp_call(self.db_path, self.actor, tool, {"ticket_id": tid}, status="CONFLICT")
                return _error(tool, f"Cannot overwrite draft on already CLOSED ticket {tid}.")

            conn.execute(
                """
                UPDATE tickets
                SET rca_draft = ?, approval_status = 'DRAFT', status = 'PENDING_APPROVAL'
                WHERE ticket_id = ?
                """,
                (body, tid),
            )
            conn.execute(
                """
                INSERT INTO audit_log (actor, action, target, details, created_at)
                VALUES (?, 'MCP:save_rca_draft', ?, ?, ?)
                """,
                (
                    self.actor,
                    tid,
                    f"Saved RCA draft ({len(body)} chars); status -> PENDING_APPROVAL (human review required)",
                    datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                ),
            )
            conn.commit()
        finally:
            conn.close()

        return {
            "ok": True,
            "tool": tool,
            "ticket_id": tid,
            "approval_status": "DRAFT",
            "status": "PENDING_APPROVAL",
            "draft_length": len(body),
        }
