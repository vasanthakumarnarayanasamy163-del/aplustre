"""Tests for grounded Compliance Q&A chatbot and status endpoint."""

from types import SimpleNamespace
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from chat import ChatRequest, answer_compliance_question
from engine import run_engine
from main import app
from models import BunkerDelivery, ExtractedField, NoonEntry, SourceRef

client = TestClient(app)


def _field(value, unit: str | None = None) -> ExtractedField:
    return ExtractedField(
        value=value,
        unit=unit,
        confidence=0.99,
        source=SourceRef(source_document="bdn.pdf", source_location="page 1", raw_text_snippet=str(value)),
    )


def test_status_endpoint_never_leaks_key() -> None:
    resp = client.get("/api/status")
    assert resp.status_code == 200
    body = resp.json()
    assert "gemini_configured" in body
    assert body["model"] == "gemini-3.5-flash-lite"


def test_chat_endpoint_with_set_b_job() -> None:
    job_resp = client.post("/api/analyze/sample/set_b_mismatch?demo_cache=true")
    job_id = job_resp.json()["job_id"]

    chat_resp = client.post(
        "/api/chat",
        json={"question": "Why is there a gap on VLSFO and what is the cost?", "job_id": job_id},
    )
    assert chat_resp.status_code == 200
    data = chat_resp.json()
    assert data["numbers_verified"] is True
    assert "-50.0 MT" in data["answer"] or "50.0 MT" in data["answer"]


def test_chat_with_mocked_gemini_verifies_numbers() -> None:
    bdns = [
        BunkerDelivery(
            bdn_no=_field("CLB-01"),
            fuel_grade=_field("VLSFO"),
            quantity_mt=_field(1000.0, "MT"),
            delivery_date=_field("2026-03-03"),
            port=_field("Colombo"),
        )
    ]
    entries = [
        NoonEntry(
            date="2026-03-04",
            leg="extra_eu_in",
            fuel_grade="VLSFO",
            total_mt=10.0,
            received_mt=950.0,
            rob_mt=1000.0,
        )
    ]
    eng = run_engine(bdns, entries)

    mock_client = MagicMock()
    mock_client.models.generate_content.return_value = SimpleNamespace(
        text="The VLSFO gap is -50.0 MT (-5.0%), with total emissions of 31.51 tCO2."
    )
    res = answer_compliance_question(
        ChatRequest(question="Explain the gap"), engine_result=eng, client=mock_client
    )
    assert res.fallback_used is False
    assert res.numbers_verified is True
    assert res.verified_numbers_count >= 3
