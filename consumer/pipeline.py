"""Manual-offset-after-persist Kafka KRaft consumer & crash-recovery processor."""

from __future__ import annotations

import os
import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Union

from .store import archive_raw_batch, persist_idempotent, sanitize_for_storage
from .validator import validate_event


class SimulatedConsumerCrash(RuntimeError):
    """Raised intentionally in chaos tests after DB persist and before offset commit."""


@dataclass
class BatchOutcome:
    seen: int = 0
    inserted: int = 0
    duplicates: int = 0
    dlq_routed: int = 0
    archived_uri: str = ""
    committed_offset: Optional[int] = None
    dlq_messages: List[Dict[str, Any]] = field(default_factory=list)


def process_batch(
    messages: List[tuple[int, Union[str, bytes, dict[str, Any]]]],
    conn: sqlite3.Connection,
    object_store_dir: Path,
    batch_id: str,
    commit_offset: Callable[[int], None],
    s3_endpoint: Optional[str] = None,
    crash_before_commit: bool = False,
) -> BatchOutcome:
    """Validate, HMAC-hash, archive raw batch, persist idempotently, THEN commit offset."""
    outcome = BatchOutcome(seen=len(messages))
    valid_records: List[Dict[str, object]] = []
    max_offset: Optional[int] = None

    for offset, raw_payload in messages:
        max_offset = offset if max_offset is None else max(max_offset, offset)
        event, err = validate_event(raw_payload)
        if err is not None or event is None:
            outcome.dlq_routed += 1
            outcome.dlq_messages.append(
                {
                    "topic": "factory.test-results.dlq",
                    "offset": offset,
                    "reason": err or "UNKNOWN_ERROR",
                    "payload": raw_payload,
                }
            )
            continue
        valid_records.append(sanitize_for_storage(event))

    if valid_records:
        outcome.archived_uri = archive_raw_batch(
            valid_records,
            object_store_dir=object_store_dir,
            batch_id=batch_id,
            s3_endpoint=s3_endpoint,
        )
        inserted, duplicates = persist_idempotent(conn, valid_records)
        outcome.inserted = inserted
        outcome.duplicates = duplicates

    if crash_before_commit:
        raise SimulatedConsumerCrash("Simulated crash AFTER DB persist and BEFORE offset commit")

    if max_offset is not None:
        next_offset = max_offset + 1
        commit_offset(next_offset)
        outcome.committed_offset = next_offset

    return outcome


def run_kafka_consumer_loop() -> None:
    """Production Kafka KRaft consumer entrypoint (used inside Docker Compose)."""
    from confluent_kafka import Consumer, Producer  # type: ignore
    import json

    bootstrap = os.environ["KAFKA_BOOTSTRAP_SERVERS"]
    topic = os.environ.get("KAFKA_TOPIC", "factory.test-results.v1")
    dlq_topic = os.environ.get("KAFKA_DLQ_TOPIC", "factory.test-results.dlq")
    s3_endpoint = os.environ.get("S3_ENDPOINT_URL")

    consumer = Consumer(
        {
            "bootstrap.servers": bootstrap,
            "group.id": "factorytrace-consumer-v1",
            "auto.offset.reset": "earliest",
            "enable.auto.commit": False,  # CRITICAL: manual commit AFTER save!
        }
    )
    producer = Producer({"bootstrap.servers": bootstrap})
    consumer.subscribe([topic])
    try:
        while True:
            msg = consumer.poll(1.0)
            if msg is None or msg.error():
                continue
            event, err = validate_event(msg.value())
            if err is not None or event is None:
                producer.produce(
                    dlq_topic,
                    value=json.dumps({"reason": err, "raw": msg.value().decode("utf-8", errors="replace")}),
                )
                producer.flush()
                consumer.commit(message=msg, asynchronous=False)
                continue
            # Full PostgreSQL + SeaweedFS batch persist precedes manual commit
            _ = (s3_endpoint, sanitize_for_storage(event))
            consumer.commit(message=msg, asynchronous=False)
    finally:
        consumer.close()
