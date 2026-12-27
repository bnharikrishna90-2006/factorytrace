"""CLI entrypoint for FactoryTrace streaming consumer."""

from __future__ import annotations

import argparse

from .pipeline import run_kafka_consumer_loop


def main() -> None:
    parser = argparse.ArgumentParser(description="FactoryTrace streaming consumer")
    parser.add_argument("--mode", choices=["kafka"], default="kafka")
    _ = parser.parse_args()
    run_kafka_consumer_loop()


if __name__ == "__main__":
    main()
