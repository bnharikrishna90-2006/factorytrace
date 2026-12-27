"""HMAC-SHA256 operator pseudonymization and 90-day retention purge."""

from __future__ import annotations

import hashlib
import hmac
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Optional

DEFAULT_DEV_SECRET = "factorytrace-dev-hmac-secret-override-in-prod-2026"


def get_hmac_secret(secret: Optional[str] = None) -> bytes:
    raw = secret or os.environ.get("OPERATOR_HMAC_SECRET", DEFAULT_DEV_SECRET)
    return raw.encode("utf-8")


def hash_operator_id(operator_id: str, secret: Optional[str] = None) -> str:
    """Replace raw operator badge ID with keyed HMAC-SHA256 pseudonym.

    Never stores the raw identifier. Returns a stable 24-hex-char token prefixed
    with ``op_`` suitable for short-term shift correlation during incident triage.
    """
    if not operator_id or not operator_id.strip():
        raise ValueError("operator_id must be non-empty")
    digest = hmac.new(
        get_hmac_secret(secret),
        operator_id.strip().encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"op_{digest[:24]}"


def purge_expired_operator_refs(
    conn: sqlite3.Connection,
    retention_days: int = 90,
    actor: str = "retention-job",
    reference_now: Optional[datetime] = None,
) -> int:
    """Nullify operator_ref older than ``retention_days`` and log to audit_log."""
    if retention_days < 1:
        raise ValueError("retention_days must be >= 1")
    now = reference_now or datetime.now(timezone.utc)
    cutoff_iso = (now - timedelta(days=retention_days)).strftime("%Y-%m-%dT%H:%M:%SZ")

    cur = conn.execute(
        """
        UPDATE test_results
        SET operator_ref = NULL
        WHERE operator_ref IS NOT NULL AND tested_at < ?
        """,
        (cutoff_iso,),
    )
    purged_count = cur.rowcount

    conn.execute(
        """
        INSERT INTO audit_log (actor, action, target, details, created_at)
        VALUES (?, 'PURGE_OPERATOR_REFS', 'test_results', ?, ?)
        """,
        (
            actor,
            f"Nullified {purged_count} operator_ref values tested before {cutoff_iso} (>{retention_days}d retention)",
            now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        ),
    )
    conn.commit()
    return purged_count
