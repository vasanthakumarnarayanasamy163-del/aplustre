"""Unit tests for agent loop, grounded explanation, number-check, and draft report."""

from types import SimpleNamespace
from unittest.mock import MagicMock

from agent import run_compliance_agent
from engine import run_engine
from explain import generate_explanation, verify_explanation_numbers
from models import BunkerDelivery, ExtractedField, NoonEntry, SourceRef
from report import render_html_report, render_markdown_report


def _field(value, unit: str | None = None, doc: str = "bdn.pdf", loc: str = "page 1") -> ExtractedField:
    return ExtractedField(
        value=value,
        unit=unit,
        confidence=0.99,
        source=SourceRef(source_document=doc, source_location=loc, raw_text_snippet=str(value)),
    )


def _sample_set_b() -> tuple[list[BunkerDelivery], list[NoonEntry]]:
    bdns = [
        BunkerDelivery(
            bdn_no=_field("CLB-BDN-2026-03-0142"),
            fuel_grade=_field("VLSFO"),
            quantity_mt=_field(1000.0, "MT", "bdn.pdf", "page 1, Quantity delivered"),
            delivery_date=_field("2026-03-03"),
            port=_field("Colombo"),
        )
    ]
    entries = [
        NoonEntry(
            date="2026-03-04",
            leg="extra_eu_in",
            fuel_grade="VLSFO",
            total_mt=13.3,
            received_mt=950.0,
            rob_mt=1448.7,
            source=SourceRef(
                source_document="noon_report_2026-03-04.pdf",
                source_location="VLSFO Received",
                raw_text_snippet="950.0 MT",
            ),
        )
    ]
    return bdns, entries


def test_number_check_rejects_fabricated_number_and_falls_back() -> None:
    """An explanation with a fabricated number must be rejected and fall back cleanly."""
    bdns, entries = _sample_set_b()
    engine_res = run_engine(bdns, entries)

    ok, _, unverified = verify_explanation_numbers(
        "The gap is 999.99 MT costing EUR 123,456.78.", engine_res
    )
    assert ok is False
    assert "999.99" in unverified

    mock_client = MagicMock()
    mock_client.models.generate_content.return_value = SimpleNamespace(
        text="The gap is 999.99 MT."
    )
    exp = generate_explanation(engine_res, client=mock_client)
    assert mock_client.models.generate_content.call_count == 2
    assert exp.fallback_used is True
    assert exp.numbers_verified is True
    assert "999.99" not in exp.summary


def test_set_b_explanation_cites_bdn_and_noon_report() -> None:
    """Set B explanation cites bdn.pdf and noon_report_2026-03-04.pdf and renders report."""
    bdns, entries = _sample_set_b()
    engine_res, trace = run_compliance_agent(bdns, entries, use_live_agent=False)
    assert len(trace) == 5
    assert all(step.fallback_used is True for step in trace)

    exp = generate_explanation(engine_res, client=None)
    assert exp.numbers_verified is True
    cited_docs = {c.source_document for c in exp.citations}
    assert "bdn.pdf" in cited_docs
    assert "noon_report_2026-03-04.pdf" in cited_docs

    md = render_markdown_report(engine_res, exp, trace)
    html = render_html_report(engine_res, exp, trace)
    assert "SAMPLE DATA" in md
    assert "Draft for operator and verifier review" in md
    assert "<html>" in html


def test_agent_function_calling_records_trace() -> None:
    """Mocked Gemini function calling executes tools and records AgentTraceStep."""
    bdns, entries = _sample_set_b()
    mock_client = MagicMock()
    call_1 = SimpleNamespace(name="tool_reconcile_receipts", args={})
    call_2 = SimpleNamespace(name="tool_calculate_emissions", args={})
    mock_client.models.generate_content.side_effect = [
        SimpleNamespace(
            function_calls=[call_1, call_2],
            candidates=[SimpleNamespace(content="model-turn")],
        ),
        SimpleNamespace(function_calls=[], text="Done"),
    ]

    engine_res, trace = run_compliance_agent(bdns, entries, client=mock_client)
    assert len(trace) == 2
    assert trace[0].tool_name == "reconcile_receipts"
    assert trace[0].fallback_used is False
    assert engine_res.anomalies[0].type == "quantity_mismatch"
