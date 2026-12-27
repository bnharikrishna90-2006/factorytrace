"""Weekly Excel report generator using openpyxl (summary, pivot matrix & bar chart)."""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path


def generate_weekly_excel_report(db_path: Path, output_path: Path) -> Path:
    """Create a 3-sheet formatted Excel workbook with a native BarChart."""
    from openpyxl import Workbook  # type: ignore
    from openpyxl.chart import BarChart, Reference  # type: ignore
    from openpyxl.styles import Font, PatternFill  # type: ignore

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row

    line_rows = [
        dict(r)
        for r in conn.execute(
            """
            SELECT l.factory_id, d.line_id, COUNT(*) AS tests,
                   SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) AS fails,
                   ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS fail_pct
            FROM test_results t JOIN devices d ON d.serial_no=t.serial_no JOIN lines l ON l.line_id=d.line_id
            WHERE t.tested_at >= '2026-11-30T00:00:00Z'
            GROUP BY l.factory_id, d.line_id ORDER BY fail_pct DESC
            """
        ).fetchall()
    ]
    pivot_rows = [
        dict(r)
        for r in conn.execute(
            """
            SELECT d.line_id, t.test_name,
                   ROUND(100.0 * SUM(CASE WHEN t.result='FAIL' THEN 1 ELSE 0 END) / COUNT(*), 2) AS fail_pct
            FROM test_results t JOIN devices d ON d.serial_no=t.serial_no
            WHERE t.tested_at >= '2026-11-30T00:00:00Z'
            GROUP BY d.line_id, t.test_name ORDER BY d.line_id, t.test_name
            """
        ).fetchall()
    ]
    conn.close()

    wb = Workbook()
    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    # Sheet 1: Executive Summary
    ws = wb.active
    ws.title = "Executive Summary"
    ws.append(["Factory", "Line", "Total Tests", "Failed Tests", "Failure Rate (%)"])
    for col in range(1, 6):
        cell = ws.cell(row=1, column=col)
        cell.fill = header_fill
        cell.font = header_font
    for r in line_rows:
        ws.append([r["factory_id"], r["line_id"], r["tests"], r["fails"], r["fail_pct"]])

    chart = BarChart()
    chart.title = "Failure Rate (%) by Line"
    chart.y_axis.title = "Failure Rate (%)"
    data = Reference(ws, min_col=5, min_row=1, max_row=len(line_rows) + 1)
    cats = Reference(ws, min_col=2, min_row=2, max_row=len(line_rows) + 1)
    chart.add_data(data, titles_from_data=True)
    chart.set_categories(cats)
    ws.add_chart(chart, "G2")

    # Sheet 2: Pivot Matrix (Line x Test Name)
    ws_piv = wb.create_sheet("Line x Test Pivot")
    tests = sorted({r["test_name"] for r in pivot_rows})
    lines = sorted({r["line_id"] for r in pivot_rows})
    lookup = {(r["line_id"], r["test_name"]): r["fail_pct"] for r in pivot_rows}
    ws_piv.append(["Line", *tests])
    for col in range(1, len(tests) + 2):
        cell = ws_piv.cell(row=1, column=col)
        cell.fill = header_fill
        cell.font = header_font
    for lid in lines:
        ws_piv.append([lid, *[lookup.get((lid, tn), 0.0) for tn in tests]])

    # Sheet 3: Notes & Disclaimer
    ws_meta = wb.create_sheet("Methodology")
    ws_meta.append(["Item", "Value"])
    ws_meta.append(["Project", "FactoryTrace — B N Harikrishna"])
    ws_meta.append(["Data Notice", "100% synthetic manufacturing test data"])
    ws_meta.append(["Privacy", "Operator IDs pseudonymized via HMAC-SHA256 prior to storage"])

    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(str(output_path))
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate weekly FactoryTrace Excel report")
    parser.add_argument("--db", type=Path, default=Path("data/factorytrace.db"))
    parser.add_argument("--out", type=Path, default=Path("data/exports/weekly_factorytrace_report.xlsx"))
    args = parser.parse_args()
    out = generate_weekly_excel_report(args.db, args.out)
    print(f"Saved Excel report to {out}")


if __name__ == "__main__":
    main()
