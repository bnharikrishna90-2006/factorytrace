"""Strict event validation and dead-letter classification."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Literal, Optional, Tuple, Union

from pydantic import BaseModel, Field, ValidationError, field_validator

from simulator.config import TEST_NAMES

ALLOWED_TESTS = set(TEST_NAMES)


class TestEventPayload(BaseModel):
    event_id: str = Field(..., min_length=3, max_length=64)
    serial_no: str = Field(..., min_length=3, max_length=64)
    station_id: str = Field(..., min_length=3, max_length=32)
    test_name: str
    result: Literal["PASS", "FAIL"]
    measured_value: float = Field(..., ge=0.0, le=100000.0)
    firmware_version: str = Field(..., min_length=2, max_length=32)
    operator_id: Optional[str] = None
    operator_ref: Optional[str] = None
    tested_at: str
    ingested_at: Optional[str] = None
    is_retest: int = Field(default=0, ge=0, le=1)
    is_late: int = Field(default=0, ge=0, le=1)

    @field_validator("test_name")
    @classmethod
    def check_test_name(cls, v: str) -> str:
        if v not in ALLOWED_TESTS:
            raise ValueError(f"UNKNOWN_TEST_NAME: {v}")
        return v

    @field_validator("tested_at")
    @classmethod
    def check_tested_at(cls, v: str) -> str:
        try:
            datetime.fromisoformat(v.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(f"UNPARSEABLE_TIMESTAMP: {v}") from exc
        return v


def _classify_error(exc: ValidationError) -> str:
    errs = exc.errors()
    if not errs:
        return "SCHEMA_VALIDATION_FAILED"
    first = errs[0]
    loc = ".".join(str(x) for x in first.get("loc", []))
    msg = str(first.get("msg", ""))
    if "UNKNOWN_TEST_NAME" in msg:
        return "UNKNOWN_TEST_NAME"
    if "UNPARSEABLE_TIMESTAMP" in msg:
        return "UNPARSEABLE_TIMESTAMP"
    if loc == "serial_no":
        return "MISSING_SERIAL_NO"
    if loc == "measured_value":
        return "NEGATIVE_MEASURED_VALUE"
    if loc == "result":
        return "INVALID_RESULT_ENUM"
    return f"INVALID_{loc.upper() or 'FIELD'}"


def validate_event(raw: Union[str, bytes, dict[str, Any]]) -> Tuple[Optional[TestEventPayload], Optional[str]]:
    """Validate raw Kafka event message. Returns (event, None) or (None, dlq_reason)."""
    if isinstance(raw, (str, bytes)):
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            return None, "CORRUPT_JSON_FRAME"
    elif isinstance(raw, dict):
        payload = raw
    else:
        return None, "INVALID_PAYLOAD_TYPE"

    if not isinstance(payload, dict):
        return None, "INVALID_PAYLOAD_TYPE"

    try:
        event = TestEventPayload.model_validate(payload)
    except ValidationError as exc:
        return None, _classify_error(exc)

    return event, None
