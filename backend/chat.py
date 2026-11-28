"""Grounded Compliance Q&A chatbot powered by Gemini with deterministic fallback."""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Literal

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from explain import verify_explanation_numbers
from models import EngineResult, SourceRef

logger = logging.getLogger(__name__)
MODEL_ID = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
PROMPTS_DIR = Path(__file__).parent / "prompts"


class ChatMessage(BaseModel):
    """Single message in a Q&A conversation."""

    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """Incoming chat request optionally scoped to an analyzed voyage job."""

    question: str = Field(min_length=1, max_length=2000)
    job_id: str | None = None
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)


class ChatResponse(BaseModel):
    """Chatbot response with grounding and number-check metadata."""

    answer: str
    numbers_verified: bool
    verified_numbers_count: int = 0
    citations: list[SourceRef] = Field(default_factory=list)
    fallback_used: bool = False


def is_gemini_configured() -> bool:
    """Return True if a non-placeholder Gemini API key is present in env."""
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    return bool(api_key and api_key != "your_gemini_api_key_here")


def _get_client() -> genai.Client | None:
    if not is_gemini_configured():
        return None
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=15000))


def _deterministic_chat_fallback(
    question: str,
    engine_result: EngineResult | None,
) -> ChatResponse:
    """Provide a deterministic, grounded answer when Gemini is unavailable."""
    if engine_result is None:
        return ChatResponse(
            answer=(
                "Upload a BDN PDF/image, Noon Report PDF, or Fuel Log CSV (or load a sample voyage) "
                "so I can answer questions about your voyage emissions, BDN reconciliation, and EU ETS cost. "
                "Under EU ETS Maritime, non-EU to EU voyages are scoped at 50% and EU berth/intra-EU legs at 100%."
            ),
            numbers_verified=True,
            verified_numbers_count=0,
            citations=[],
            fallback_used=True,
        )

    q = question.lower()
    citations = [ref for a in engine_result.anomalies for ref in a.refs]

    if any(k in q for k in ("gap", "mismatch", "sounding", "bdn", "anomaly", "why", "issue")):
        if not engine_result.anomalies:
            answer = (
                "No anomalies were detected in this voyage. All BDN receipts, soundings, "
                "ROB continuity, and dates reconcile within tolerance."
            )
        else:
            parts = [f"[{a.severity.upper()}] {a.message}." for a in engine_result.anomalies]
            if engine_result.gap_sensitivity:
                gs = engine_result.gap_sensitivity
                parts.append(
                    f"Financial exposure for the {gs['unreconciled_mt']} MT gap is "
                    f"EUR {gs['eur_if_50pct_scope']:,.2f} (50% scope) to "
                    f"EUR {gs['eur_if_100pct_scope']:,.2f} (100% scope)."
                )
            answer = " ".join(parts)
    elif any(k in q for k in ("cost", "ets", "eur", "price", "co2", "emission")):
        answer = (
            f"Total voyage emissions are {engine_result.emissions_tco2:.2f} tCO2, "
            f"with {engine_result.in_scope_tco2:.2f} tCO2 in EU ETS scope "
            f"and an estimated allowance cost of EUR {engine_result.ets_cost_eur:,.2f}."
        )
    elif any(k in q for k in ("cii", "rating", "carbon intensity", "fueleu", "fuel eu", "mrv",
                                        "regulation", "compliance", "imo", "marpol", "ghg", "eu ets",
                                        "allowance", "eua", "scope", "intra", "voyage", "report",
                                        "monitor", "verify", "verif", "audit", "penalty", "fine")):
        answer = (
            f"This voyage has {engine_result.emissions_tco2:.2f} tCO2 total emissions, "
            f"{engine_result.in_scope_tco2:.2f} tCO2 in EU ETS scope, "
            f"and an estimated EUA cost of EUR {engine_result.ets_cost_eur:,.2f}. "
            "For general compliance questions, please ask without voyage context loaded, "
            "or be specific about what aspect of this voyage you need explained."
        )
    else:
        answer = (
            f"I can see this voyage has {engine_result.emissions_tco2:.2f} tCO2 total. "
            "Could you clarify your question? For example: ask about anomalies, ETS cost, "
            "BDN gaps, or scope calculations for this voyage — or ask a general EU ETS / CII question."
        )

    ok, count, _ = verify_explanation_numbers(answer, engine_result)
    return ChatResponse(
        answer=answer,
        numbers_verified=ok,
        verified_numbers_count=count,
        citations=citations,
        fallback_used=True,
    )


def answer_compliance_question(
    request: ChatRequest,
    engine_result: EngineResult | None = None,
    client: genai.Client | None = None,
) -> ChatResponse:
    """Answer a user question grounded in EngineResult with code number-check."""
    active_client = client or _get_client()
    if active_client is None:
        return _deterministic_chat_fallback(request.question, engine_result)

    system_prompt = (PROMPTS_DIR / "chat.md").read_text(encoding="utf-8")
    citations = [ref for a in engine_result.anomalies for ref in a.refs] if engine_result else []

    context_block = "No voyage has been analyzed yet."
    if engine_result is not None:
        sanitized = engine_result.model_copy(
            update={
                "anomalies": [
                    a.model_copy(
                        update={
                            "refs": [
                                r.model_copy(update={"raw_text_snippet": "[redacted]"})
                                for r in a.refs
                            ]
                        }
                    )
                    for a in engine_result.anomalies
                ]
            }
        )
        context_block = f"Current Voyage EngineResult JSON:\n{sanitized.model_dump_json(indent=2)}"

    history_text = "\n".join(f"{m.role.upper()}: {m.content}" for m in request.history[-6:])
    prompt = f"{context_block}\n\nConversation:\n{history_text}\nUSER: {request.question}"

    current_prompt = prompt
    for attempt in range(2):
        try:
            response = active_client.models.generate_content(
                model=MODEL_ID,
                contents=current_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.2,
                ),
            )
            text = (response.text or "").strip()
            if not text:
                break

            if engine_result is not None:
                ok, count, unverified = verify_explanation_numbers(text, engine_result)
                if ok:
                    return ChatResponse(
                        answer=text,
                        numbers_verified=True,
                        verified_numbers_count=count,
                        citations=citations,
                        fallback_used=False,
                    )
                if attempt == 0:
                    current_prompt = (
                        f"{prompt}\n\nYour previous draft contained numbers not present in EngineResult: "
                        f"{unverified}. Rewrite using ONLY numbers from EngineResult."
                    )
                    continue
                return _deterministic_chat_fallback(request.question, engine_result)

            return ChatResponse(
                answer=text,
                numbers_verified=True,
                verified_numbers_count=0,
                citations=[],
                fallback_used=False,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("Gemini chat fallback triggered: %s", exc)
            break

    return _deterministic_chat_fallback(request.question, engine_result)
