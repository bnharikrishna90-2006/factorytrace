"""MCP Python SDK stdio server wrapping FactoryTraceMCPTools."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Optional

from .tools import FactoryTraceMCPTools


def build_fastmcp_server(db_path: Path):
    """Build a FastMCP server instance exposing the exact 5 FactoryTrace tools."""
    from mcp.server.fastmcp import FastMCP  # type: ignore

    tools = FactoryTraceMCPTools(db_path=db_path, actor="mcp-stdio-client")
    mcp = FastMCP("FactoryTrace")

    @mcp.tool()
    def get_device_history(serial_no: str) -> str:
        """Fetch device metadata and full ordered test/retest history for a serial_no."""
        return json.dumps(tools.get_device_history(serial_no))

    @mcp.tool()
    def get_failure_rate(
        factory: Optional[str] = None,
        line: Optional[str] = None,
        from_date: Optional[str] = None,
        to_date: Optional[str] = None,
    ) -> str:
        """Compute failure rates by test, firmware, station, and retest recovery."""
        return json.dumps(tools.get_failure_rate(factory, line, from_date, to_date))

    @mcp.tool()
    def compare_batches(test_name: str) -> str:
        """Compare component batch & supplier failure rates for a specific test_name."""
        return json.dumps(tools.compare_batches(test_name))

    @mcp.tool()
    def search_tickets(text: str) -> str:
        """Search existing incident tickets by keyword, line_id, or ticket_id."""
        return json.dumps(tools.search_tickets(text))

    @mcp.tool()
    def save_rca_draft(ticket_id: str, text: str) -> str:
        """Save an RCA draft on an open ticket. Requires human approval to close."""
        return json.dumps(tools.save_rca_draft(ticket_id, text))

    return mcp


def main() -> None:
    db_path = Path(os.environ.get("FACTORYTRACE_DB", "data/factorytrace.db"))
    mcp = build_fastmcp_server(db_path)
    mcp.run()


if __name__ == "__main__":
    main()
