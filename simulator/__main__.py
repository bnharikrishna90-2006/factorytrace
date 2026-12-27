"""CLI entrypoint: python3 -m simulator --events 1000000 --seed 20261227."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .config import DEFAULT_EVENTS, DEFAULT_SEED
from .runner import build_database, export_web_bundle


def main() -> None:
    parser = argparse.ArgumentParser(description="Build FactoryTrace synthetic dataset & SQLite DB")
    parser.add_argument("--events", type=int, default=DEFAULT_EVENTS, help="Approximate target test events")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help="Deterministic random seed")
    parser.add_argument("--db", type=Path, default=Path("data/factorytrace.db"), help="Output SQLite DB path")
    parser.add_argument("--export-bundle", type=Path, default=None, help="Optional JS bundle output for web/")
    parser.add_argument("--eval-json", type=Path, default=None, help="Optional agent eval JSON to embed in bundle")
    args = parser.parse_args()

    summary = build_database(db_path=args.db, target_events=args.events, seed=args.seed)
    print(json.dumps(summary, indent=2))

    if args.export_bundle is not None:
        eval_data = None
        if args.eval_json and args.eval_json.exists():
            eval_data = json.loads(args.eval_json.read_text(encoding="utf-8"))
        export_web_bundle(args.db, args.export_bundle, eval_results=eval_data)
        print(f"Exported web bundle to {args.export_bundle} ({args.export_bundle.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
