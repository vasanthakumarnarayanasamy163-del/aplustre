"""Draft compliance report generator (HTML and Markdown)."""

from __future__ import annotations

from html import escape

from models import AgentTraceStep, EngineResult, ExplanationResult


def render_markdown_report(
    engine_result: EngineResult,
    explanation: ExplanationResult,
    trace: list[AgentTraceStep],
) -> str:
    """Render a draft Markdown report for operator and verifier review."""
    lines = [
        "# Aplustre — Carbon Compliance Draft Report",
        "",
        "> **SAMPLE DATA — Draft for operator and verifier review; not a verified emissions report.**",
        "> **Scope Disclosure:** CO2 only. CH4, N2O, FuelEU and CII are not modelled in this prototype.",
        "",
        "## 1. Executive Summary",
        explanation.summary,
        "",
        (
            f"- **Number-Check Status:** {'PASSED' if explanation.numbers_verified else 'FAILED'} "
            f"({explanation.verified_numbers_count} numbers traced to the engine)"
        ),
        "",
        "## 2. Key Metrics",
        f"- **Total CO2 (all legs):** {engine_result.emissions_tco2:.2f} tCO2",
        f"- **EU ETS In-Scope CO2:** {engine_result.in_scope_tco2:.2f} tCO2",
        f"- **Estimated ETS Cost:** EUR {engine_result.ets_cost_eur:,.2f}",
        "",
        "## 3. Anomalies & Provenance",
    ]
    if not engine_result.anomalies:
        lines.append("- None detected.")
    else:
        for anom in engine_result.anomalies:
            refs_str = "; ".join(f"{r.source_document} ({r.source_location})" for r in anom.refs)
            lines.append(f"- **[{anom.severity.upper()}] {anom.type}:** {anom.message} — *Sources: {refs_str}*")

    lines.extend(["", "## 4. Regulatory Assumptions & Factors"])
    for a in engine_result.assumptions:
        status = "VERIFIED" if a.verified else "UNVERIFIED"
        lines.append(f"- **{a.name}:** {a.value} {a.unit or ''} — {a.source} (`{status}`)")

    lines.extend(["", "## 5. Agent Tool Trace"])
    for step in trace:
        lines.append(f"- `{step.tool_name}` ({step.duration_ms} ms, fallback={step.fallback_used})")

    return "\n".join(lines)


def render_html_report(
    engine_result: EngineResult,
    explanation: ExplanationResult,
    trace: list[AgentTraceStep],
) -> str:
    """Render a standalone HTML draft report."""
    md = render_markdown_report(engine_result, explanation, trace)
    return (
        "<!DOCTYPE html><html><head><meta charset='utf-8'>"
        "<title>Aplustre Draft Report</title>"
        "<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;line-height:1.5}"
        "pre{white-space:pre-wrap;background:#f8fafc;padding:1.5rem;border:1px solid #e2e8f0;border-radius:8px}</style>"
        f"</head><body><pre>{escape(md)}</pre></body></html>"
    )
