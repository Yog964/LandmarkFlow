"""HTML evaluation report generator for LandmarkFlow (PRD §7 FR15)."""

from __future__ import annotations

import html
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def generate_html_report(
    output_path: str | Path,
    dataset_name: str,
    run_id: str,
    summary: dict[str, Any],
    repairs: list[dict[str, Any]] | None = None,
    config: dict[str, Any] | None = None,
) -> str:
    """Write a self-contained HTML quality & processing report."""
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    total = max(int(summary.get("total_points", 0)), 1)
    valid_before = int(summary.get("valid_before", 0))
    valid_after = int(summary.get("valid_after", 0))
    cov_before = valid_before / total * 100.0
    cov_after = valid_after / total * 100.0
    mean_rel = float(summary.get("mean_reliability", 0.0) or 0.0)
    repairs_count = int(summary.get("repairs_count", 0))
    features_count = int(summary.get("features_count", 0))
    action_counts = summary.get("action_counts", {})
    anomaly_counts = summary.get("anomaly_counts", {})
    timing = summary.get("timing", {})

    action_rows = "".join(
        f"<tr><td>{html.escape(str(k))}</td><td>{int(v)}</td><td>{int(v)/total*100:.1f}%</td></tr>"
        for k, v in action_counts.items()
    ) or "<tr><td colspan='3'>No actions recorded</td></tr>"

    anomaly_rows = "".join(
        f"<tr><td>{html.escape(str(k))}</td><td>{int(v)}</td></tr>"
        for k, v in anomaly_counts.items()
    ) or "<tr><td colspan='2'>No anomalies detected</td></tr>"

    timing_rows = "".join(
        f"<tr><td>{html.escape(str(k))}</td><td>{float(v):.4f} s</td></tr>"
        for k, v in timing.items()
    ) or "<tr><td colspan='2'>No timing data</td></tr>"

    sample_repairs = (repairs or [])[:50]
    repair_rows = "".join(
        f"<tr><td>{r.get('frame_id', '')}</td><td>{r.get('landmark_id', '')}</td>"
        f"<td>{html.escape(str(r.get('selected') or 'abstain'))}</td>"
        f"<td>{', '.join(r.get('reason_codes', [])) or '—'}</td></tr>"
        for r in sample_repairs
    ) or "<tr><td colspan='4'>No repairs performed</td></tr>"

    created = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>LandmarkFlow Report — {html.escape(dataset_name)}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 32px; color: #1f2937; background: #f9fafb; }}
  .container {{ max-width: 960px; margin: 0 auto; background: #fff; padding: 32px; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); }}
  h1 {{ margin: 0 0 4px; color: #1d4ed8; }}
  .meta {{ color: #6b7280; font-size: 13px; margin-bottom: 24px; }}
  .grid {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 24px; }}
  .card {{ background: #f3f4f6; padding: 16px; border-radius: 8px; }}
  .card .label {{ font-size: 12px; color: #6b7280; }}
  .card .value {{ font-size: 22px; font-weight: 700; margin-top: 4px; }}
  h2 {{ font-size: 17px; margin: 24px 0 8px; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
  th, td {{ text-align: left; padding: 8px 10px; border-bottom: 1px solid #e5e7eb; }}
  th {{ color: #4b5563; font-weight: 600; background: #f9fafb; }}
  pre {{ background: #111827; color: #e5e7eb; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 12px; }}
</style>
</head>
<body>
<div class="container">
  <h1>LandmarkFlow Processing Report</h1>
  <div class="meta">Dataset: <strong>{html.escape(dataset_name)}</strong> · Run ID: <code>{html.escape(run_id)}</code> · Generated: {created}</div>

  <div class="grid">
    <div class="card"><div class="label">Mean Reliability</div><div class="value">{mean_rel:.3f}</div></div>
    <div class="card"><div class="label">Coverage Before → After</div><div class="value">{cov_before:.1f}% → {cov_after:.1f}%</div></div>
    <div class="card"><div class="label">Repairs Applied</div><div class="value">{repairs_count}</div></div>
    <div class="card"><div class="label">Feature Series</div><div class="value">{features_count}</div></div>
  </div>

  <h2>ALRR Action Breakdown</h2>
  <table><thead><tr><th>Action</th><th>Count</th><th>Share</th></tr></thead><tbody>{action_rows}</tbody></table>

  <h2>Detected Anomalies</h2>
  <table><thead><tr><th>Reason Code</th><th>Occurrences</th></tr></thead><tbody>{anomaly_rows}</tbody></table>

  <h2>Stage Timing</h2>
  <table><thead><tr><th>Stage</th><th>Duration</th></tr></thead><tbody>{timing_rows}</tbody></table>

  <h2>Sample Repair Decisions (up to 50)</h2>
  <table><thead><tr><th>Frame</th><th>Landmark</th><th>Selected Method</th><th>Reasons</th></tr></thead><tbody>{repair_rows}</tbody></table>

  <h2>Source Integrity</h2>
  <p>Raw SHA-256: <code>{html.escape(str(summary.get('raw_hash', 'N/A')))}</code></p>
</div>
</body>
</html>"""

    output_path.write_text(doc, encoding="utf-8")
    return str(output_path)
