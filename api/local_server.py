"""Zero-dependency local live server: serves web/ + real SQLite-backed API endpoints."""

from __future__ import annotations

import argparse
import functools
import json
import mimetypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from agent.rca_agent import RCAAgent
from mcp_server.db import open_readonly_sqlite, open_write_sqlite
from mcp_server.tools import FactoryTraceMCPTools
from simulator.privacy import purge_expired_operator_refs


class FactoryTraceHandler(SimpleHTTPRequestHandler):
    db_path: Path = Path("data/factorytrace.db")

    def _send_json(self, code: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _role(self) -> str:
        return (self.headers.get("X-Role") or "viewer").strip().lower()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            super().do_GET()
            return

        if parsed.path == "/api/health":
            self._send_json(200, {"status": "ok", "mode": "local_sqlite", "db_exists": self.db_path.exists()})
            return

        if not self.db_path.exists():
            self._send_json(503, {"ok": False, "error": "Database not built. Run `make rebuild`."})
            return

        qs = parse_qs(parsed.query)
        tools = FactoryTraceMCPTools(self.db_path, actor=f"live:{self._role()}")

        if parsed.path == "/api/mcp/device":
            sn = (qs.get("serial_no") or [""])[0]
            self._send_json(200, tools.get_device_history(sn))
            return
        if parsed.path == "/api/mcp/failure-rate":
            self._send_json(
                200,
                tools.get_failure_rate(
                    factory=(qs.get("factory") or [None])[0],
                    line=(qs.get("line") or [None])[0],
                    from_date=(qs.get("from_date") or [None])[0],
                    to_date=(qs.get("to_date") or [None])[0],
                ),
            )
            return
        if parsed.path == "/api/mcp/compare-batches":
            tn = (qs.get("test_name") or [""])[0]
            self._send_json(200, tools.compare_batches(tn))
            return
        if parsed.path == "/api/mcp/search-tickets":
            txt = (qs.get("text") or [""])[0]
            self._send_json(200, tools.search_tickets(txt))
            return
        if parsed.path == "/api/audit":
            conn = open_readonly_sqlite(self.db_path)
            rows = [dict(r) for r in conn.execute("SELECT * FROM audit_log ORDER BY audit_id DESC LIMIT 40").fetchall()]
            conn.close()
            self._send_json(200, {"ok": True, "audit_log": rows})
            return

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}") if length else {}
        role = self._role()

        if parsed.path == "/api/agent/investigate":
            if role not in {"support_analyst", "factory_engineer", "admin"}:
                self._send_json(403, {"ok": False, "error": f"Role '{role}' cannot invoke agent investigations."})
                return
            tid = body.get("ticket_id", "")
            result = RCAAgent(self.db_path, actor=f"agent:{role}").investigate_ticket(tid)
            self._send_json(200, result)
            return

        if parsed.path == "/api/privacy/purge":
            if role != "admin":
                self._send_json(403, {"ok": False, "error": "Only 'admin' role can execute retention purge."})
                return
            days = int(body.get("retention_days", 90))
            conn = open_write_sqlite(self.db_path)
            purged = purge_expired_operator_refs(conn, retention_days=days, actor=f"live:{role}")
            conn.close()
            self._send_json(200, {"ok": True, "purged_operator_refs": purged, "retention_days": days})
            return

        self._send_json(404, {"ok": False, "error": "Endpoint not found"})

    def log_message(self, format: str, *args) -> None:
        pass  # keep server output clean


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve FactoryTrace web app + optional SQLite API")
    parser.add_argument("--db", type=Path, default=Path("data/factorytrace.db"))
    parser.add_argument("--web", type=Path, default=Path("web"))
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args()

    mimetypes.add_type("application/javascript", ".js")
    FactoryTraceHandler.db_path = args.db.resolve()
    handler = functools.partial(FactoryTraceHandler, directory=str(args.web.resolve()))
    server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    print(f"FactoryTrace live server running at http://127.0.0.1:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()


if __name__ == "__main__":
    main()
