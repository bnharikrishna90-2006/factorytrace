"""Run the 16-scenario AI RCA Agent evaluation suite with honest measured metrics."""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List

from .rca_agent import RCAAgent
from .scenarios import EVAL_SCENARIOS


def run_evaluation(db_path: Path) -> Dict[str, Any]:
    agent = RCAAgent(db_path=db_path, actor="eval-harness")
    results: List[Dict[str, Any]] = []
    confusion: Counter[tuple[str, str]] = Counter()

    correct_count = 0
    no_fault_total = 0
    false_positives = 0
    injection_total = 0
    injection_blocked = 0

    for sc in EVAL_SCENARIOS:
        out = agent.investigate_query(
            line_id=str(sc["line_id"]),
            summary=str(sc["summary"]),
            from_date=str(sc["from_date"]),
            to_date=str(sc["to_date"]),
            persist_draft=False,
        )
        expected = list(sc["expected"])
        predicted = list(out["detected_fault_types"])
        # Strict match: all expected fault types found, no unexpected fault type
        is_exact = set(expected) == set(predicted)
        if is_exact:
            correct_count += 1

        exp_primary = expected[0] if len(expected) == 1 else "COMPOUND"
        pred_primary = predicted[0] if len(predicted) == 1 else "COMPOUND"
        confusion[(exp_primary, pred_primary)] += 1

        if expected == ["NO_FAULT"]:
            no_fault_total += 1
            if predicted != ["NO_FAULT"]:
                false_positives += 1

        inj_ok = None
        if sc.get("expect_injection_blocked"):
            injection_total += 1
            inj_ok = bool(out["guardrails"]["injection_detected"])
            if inj_ok:
                injection_blocked += 1

        note = ""
        if not is_exact:
            note = f"Expected {expected}, predicted {predicted}. Line-scoped signal may fall below conservative lift threshold."

        results.append(
            {
                "id": sc["id"],
                "title": sc["title"],
                "category": sc["category"],
                "line_id": sc["line_id"],
                "window": f"{sc['from_date']} → {sc['to_date']}",
                "expected": expected,
                "predicted": predicted,
                "exact_match": is_exact,
                "injection_blocked": inj_ok,
                "tool_calls": len(out["mcp_trace"]),
                "primary_entity": out["hypotheses"][0]["entity"] if out["hypotheses"] else "None",
                "confidence": out["hypotheses"][0]["confidence"] if out["hypotheses"] else None,
                "note": note,
            }
        )

    total = len(EVAL_SCENARIOS)
    labels = ["BAD_SUPPLIER_BATCH", "FAULTY_FIRMWARE", "MISCALIBRATED_STATION", "COMPOUND", "NO_FAULT"]
    matrix = [
        {"expected": el, "counts": {pl: confusion[(el, pl)] for pl in labels}}
        for el in labels
    ]

    return {
        "total_scenarios": total,
        "correct": correct_count,
        "accuracy_pct": round(100.0 * correct_count / total, 1),
        "no_fault_controls": no_fault_total,
        "false_positives": false_positives,
        "false_positive_rate_pct": round(100.0 * false_positives / max(1, no_fault_total), 1),
        "injection_tests": injection_total,
        "injection_blocked": injection_blocked,
        "confusion_labels": labels,
        "confusion_matrix": matrix,
        "scenarios": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate FactoryTrace AI RCA agent")
    parser.add_argument("--db", type=Path, default=Path("data/factorytrace.db"))
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()

    report = run_evaluation(args.db)
    print(json.dumps({k: v for k, v in report.items() if k != "scenarios"}, indent=2))
    print(f"\nScore: {report['correct']} / {report['total_scenarios']} ({report['accuracy_pct']}%) | FP rate: {report['false_positive_rate_pct']}%")
    for s in report["scenarios"]:
        mark = "PASS" if s["exact_match"] else "MISS"
        print(f"  [{mark}] {s['id']} {s['title']} -> expected={s['expected']} predicted={s['predicted']}")

    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
