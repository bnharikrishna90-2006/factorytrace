"""Least-privilege DB connection helpers and mandatory MCP audit logging."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict


def open_readonly_sqlite(db_path: Path) -> sqlite3.Connection:
    """Open SQLite in strict read-only URI mode (blocks all writes at engine level)."""
    uri = f"file:{db_path.resolve()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def open_write_sqlite(db_path: Path) -> sqlite3.Connection:
    """Open write connection strictly for draft saves and append-only audit logging."""
    conn = sqlite3.connect(str(db_path.resolve()))
    conn.row_factory = sqlite3.Row
    return conn


def log_mcp_call(
    db_path: Path,
    actor: str,
    tool_name: str,
    params: Dict[str, Any],
    status: str = "OK",
) -> None:
    """Append every MCP tool invocation (valid or rejected) to audit_log."""
    conn = open_write_sqlite(db_path)
    try:
        conn.execute(
            """
            INSERT INTO audit_log (actor, action, target, details, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                actor,
                f"MCP:{tool_name}",
                status,
                json.dumps(params, sort_keys=True),
                datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            ),
        )
        conn.commit()
    finally:
        conn.close()
