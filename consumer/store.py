"""Object storage archival (SeaweedFS/S3 or local fs) + idempotent DB writer."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

from simulator.privacy import hash_operator_id

from .validator import TestEventPayload


def sanitize_for_storage(event: TestEventPayload) -> Dict[str, object]:
    """Ensure raw operator_id is NEVER written to object storage or database."""
    if event.operator_ref and not event.operator_ref.startswith("OP-"):
        op_ref = event.operator_ref
    elif event.operator_id:
        op_ref = hash_operator_id(event.operator_id)
    else:
        op_ref = None

    ingested = event.ingested_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    # Flag late/out-of-order if ingested >= 1 hour after tested_at
    tested_dt = datetime.fromisoformat(event.tested_at.replace("Z", "+00:00"))
    ing_dt = datetime.fromisoformat(ingested.replace("Z", "+00:00"))
    is_late = 1 if (event.is_late or (ing_dt - tested_dt).total_seconds() >= 3600) else 0

    return {
        "event_id": event.event_id,
        "serial_no": event.serial_no,
        "station_id": event.station_id,
        "test_name": event.test_name,
        "result": event.result,
        "measured_value": event.measured_value,
        "firmware_version": event.firmware_version,
        "operator_ref": op_ref,
        "tested_at": event.tested_at,
        "ingested_at": ingested,
        "is_retest": int(event.is_retest),
        "is_late": is_late,
    }


def archive_raw_batch(
    records: List[Dict[str, object]],
    object_store_dir: Path,
    batch_id: str,
    s3_endpoint: Optional[str] = None,
    s3_bucket: str = "factorytrace-raw",
) -> str:
    """Write HMAC-sanitized raw JSONL batch to SeaweedFS/S3 (if configured) or local fs."""
    if not records:
        return ""
    body = "\n".join(json.dumps(r, separators=(",", ":")) for r in records) + "\n"
    key = f"raw/dt={datetime.now(timezone.utc).strftime('%Y-%m-%d')}/batch_{batch_id}.jsonl"

    if s3_endpoint:
        import boto3  # type: ignore

        client = boto3.client("s3", endpoint_url=s3_endpoint)
        client.put_object(Bucket=s3_bucket, Key=key, Body=body.encode("utf-8"))
        return f"s3://{s3_bucket}/{key}"

    out_path = object_store_dir / key
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(body, encoding="utf-8")
    return str(out_path)


def persist_idempotent(conn: sqlite3.Connection, records: List[Dict[str, object]]) -> tuple[int, int]:
    """Insert validated records idempotently on event_id. Returns (inserted, duplicates)."""
    if not records:
        return 0, 0
    before = conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0]
    conn.executemany(
        """
        INSERT OR IGNORE INTO test_results (
            event_id, serial_no, station_id, test_name, result, measured_value,
            firmware_version, operator_ref, tested_at, ingested_at, is_retest, is_late
        ) VALUES (
            :event_id, :serial_no, :station_id, :test_name, :result, :measured_value,
            :firmware_version, :operator_ref, :tested_at, :ingested_at, :is_retest, :is_late
        )
        """,
        records,
    )
    conn.commit()
    after = conn.execute("SELECT COUNT(*) FROM test_results").fetchone()[0]
    inserted = after - before
    duplicates = len(records) - inserted
    return inserted, duplicates
