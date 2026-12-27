"""Production FastAPI backend for FactoryTrace (Docker Compose / PostgreSQL or SQLite)."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from agent.rca_agent import RCAAgent
from mcp_server.db import open_readonly_sqlite, open_write_sqlite
from mcp_server.tools import FactoryTraceMCPTools
from simulator.privacy import purge_expired_operator_refs

DB_PATH = Path(os.environ.get("FACTORYTRACE_DB", "data/factorytrace.db"))

app = FastAPI(title="FactoryTrace API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class DecisionBody(BaseModel):
    decision: str  # APPROVED | REJECTED
    note: str = ""


class RetentionBody(BaseModel):
    retention_days: int = 90


def _require_role(x_role: str, allowed: set[str]) -> str:
    role = (x_role or "viewer").strip().lower()
    if role not in allowed:
        raise HTTPException(status_code=403, detail=f"Role '{role}' is not permitted. Required: {sorted(allowed)}")
    return role


@app.get("/api/health")
def health():
    return {"status": "ok", "mode": "fastapi", "db_exists": DB_PATH.exists()}


@app.get("/api/tickets")
def list_tickets():
    conn = open_readonly_sqlite(DB_PATH)
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM tickets ORDER BY opened_at DESC").fetchall()]
        return {"tickets": rows}
    finally:
        conn.close()


@app.get("/api/mcp/device/{serial_no}")
def mcp_device(serial_no: str, x_role: str = Header(default="support_analyst")):
    _require_role(x_role, {"support_analyst", "factory_engineer", "admin"})
    return FactoryTraceMCPTools(DB_PATH, actor=f"api:{x_role}").get_device_history(serial_no)


@app.get("/api/mcp/failure-rate")
def mcp_failure_rate(
    factory: Optional[str] = Query(default=None),
    line: Optional[str] = Query(default=None),
    from_date: Optional[str] = Query(default=None),
    to_date: Optional[str] = Query(default=None),
    x_role: str = Header(default="support_analyst"),
):
    _require_role(x_role, {"support_analyst", "factory_engineer", "admin"})
    return FactoryTraceMCPTools(DB_PATH, actor=f"api:{x_role}").get_failure_rate(factory, line, from_date, to_date)


@app.get("/api/mcp/compare-batches")
def mcp_compare_batches(test_name: str, x_role: str = Header(default="support_analyst")):
    _require_role(x_role, {"support_analyst", "factory_engineer", "admin"})
    return FactoryTraceMCPTools(DB_PATH, actor=f"api:{x_role}").compare_batches(test_name)


@app.post("/api/agent/investigate/{ticket_id}")
def investigate_ticket(ticket_id: str, x_role: str = Header(default="support_analyst")):
    _require_role(x_role, {"support_analyst", "factory_engineer", "admin"})
    agent = RCAAgent(DB_PATH, actor=f"agent:{x_role}")
    return agent.investigate_ticket(ticket_id)


@app.post("/api/tickets/{ticket_id}/decision")
def decide_ticket(ticket_id: str, body: DecisionBody, x_role: str = Header(default="viewer")):
    role = _require_role(x_role, {"factory_engineer", "admin"})
    decision = body.decision.upper()
    if decision not in {"APPROVED", "REJECTED"}:
        raise HTTPException(status_code=400, detail="decision must be APPROVED or REJECTED")
    conn = open_write_sqlite(DB_PATH)
    try:
        tk = conn.execute("SELECT ticket_id, rca_draft FROM tickets WHERE ticket_id = ?", (ticket_id,)).fetchone()
        if not tk:
            raise HTTPException(status_code=404, detail="Ticket not found")
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        new_status = "CLOSED" if decision == "APPROVED" else "REJECTED"
        conn.execute(
            """
            UPDATE tickets
            SET status = ?, approval_status = ?, root_cause = COALESCE(?, root_cause), closed_at = ?
            WHERE ticket_id = ?
            """,
            (new_status, decision, tk["rca_draft"] if decision == "APPROVED" else None, now_iso, ticket_id),
        )
        conn.execute(
            "INSERT INTO audit_log (actor, action, target, details, created_at) VALUES (?, ?, ?, ?, ?)",
            (role, f"RCA_{decision}", ticket_id, body.note or f"Ticket {decision.lower()} by {role}", now_iso),
        )
        conn.commit()
        return {"ok": True, "ticket_id": ticket_id, "status": new_status, "approval_status": decision}
    finally:
        conn.close()


@app.post("/api/privacy/purge")
def purge_privacy(body: RetentionBody, x_role: str = Header(default="viewer")):
    role = _require_role(x_role, {"admin"})
    conn = open_write_sqlite(DB_PATH)
    try:
        count = purge_expired_operator_refs(conn, retention_days=body.retention_days, actor=f"api:{role}")
        return {"ok": True, "purged_operator_refs": count, "retention_days": body.retention_days}
    finally:
        conn.close()
