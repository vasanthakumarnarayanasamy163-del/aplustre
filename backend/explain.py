"""Grounded explanation generator with strict code-enforced number-check."""

from __future__ import annotations

import os
import re
from pathlib import Path

from google import genai
from google.genai import types

from models import EngineResult, ExplanationResult, SourceRef

MODEL_ID = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
PROMPTS_DIR = Path(__file__).parent / "prompts"


def _get_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not api_key or api_key == "your_gemini_api_key_here":
        return None
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=10000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )


def _collect_allowed_numbers(engine_result: EngineResult) -> set[float]:
    """Collect numeric values ONLY from structured numeric fields in EngineResult.

    Never reads free-text `raw_text_snippet` or `message` strings so prompt-injected
    numbers in source documents cannot poison the allowlist.
    """
    allowed: set[float] = set()

    def add_num(val: float | None) -> None:
        if val is None or isinstance(val, bool):
            return
        fval = float(val)
        for v in (fval, abs(fval)):
            allowed.add(round(v, 4))
            allowed.add(round(v, 2))
            allowed.add(round(v, 1))

    add_num(engine_result.emissions_tco2)
    add_num(engine_result.in_scope_tco2)
    add_num(engine_result.ets_cost_eur)

    for anom in engine_result.anomalies:
        add_num(anom.delta_mt)
        add_num(anom.delta_pct)
        add_num(anom.logged_mt)
        add_num(anom.bdn_mt)
        add_num(anom.stated_mt)
        add_num(anom.expected_mt)

    for legs in engine_result.consumption_by_grade.values():
        for v in legs.values():
            add_num(v)

    if engine_result.gap_sensitivity:
        for v in engine_result.gap_sensitivity.values():
            if isinstance(v, (int, float)):
                add_num(v)

    for assumption in engine_result.assumptions:
        if isinstance(assumption.value, (int, float)):
            add_num(assumption.value)
        elif isinstance(assumption.value, str):
            for match in re.findall(r"-?\d+(?:\.\d+)?", assumption.value):
                add_num(float(match))

    if engine_result.fueleu:
        for v in engine_result.fueleu.values():
            if isinstance(v, (int, float)):
                add_num(v)

    return allowed


def verify_explanation_numbers(text: str, engine_result: EngineResult) -> tuple[bool, int, list[str]]:
    """Verify every number in `text` exists in `engine_result`."""
    allowed = _collect_allowed_numbers(engine_result)
    # Strip ISO dates (e.g., 2026-03-04) and chemical formulas (tCO2)
    scrubbed = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", " ", text)
    scrubbed = re.sub(r"\btCO2e?\b", "tCO", scrubbed)
    scrubbed = re.sub(r"\b(?:EUR|USD)\s*", " ", scrubbed)
    tokens = re.findall(r"(?<![A-Za-z0-9_.-])-?\d[\d,]*(?:\.\d+)?", scrubbed)

    unverified: list[str] = []
    verified_count = 0
    for tok in tokens:
        try:
            num = round(float(tok.replace(",", "")), 4)
        except ValueError:
            continue
        if num in allowed or round(abs(num), 4) in allowed:
            verified_count += 1
        else:
            unverified.append(tok)

    return (len(unverified) == 0), verified_count, unverified


def build_templated_explanation(engine_result: EngineResult) -> ExplanationResult:
    """Deterministic non-LLM explanation using only EngineResult fields and citations."""
    lines: list[str] = []
    citations: list[SourceRef] = []

    if not engine_result.anomalies:
        lines.append(
            "No reconciliation, ROB, or date-gap anomalies were found. "
            f"Total voyage emissions are {engine_result.emissions_tco2:.2f} tCO2, "
            f"with {engine_result.in_scope_tco2:.2f} tCO2 in EU ETS scope "
            f"and an estimated allowance cost of EUR {engine_result.ets_cost_eur:,.2f}."
        )
    else:
        for anom in engine_result.anomalies:
            lines.append(f"[{anom.severity.upper()}] {anom.message}.")
            citations.extend(anom.refs)
        lines.append(
            f"Total voyage emissions are {engine_result.emissions_tco2:.2f} tCO2, "
            f"with {engine_result.in_scope_tco2:.2f} tCO2 in EU ETS scope "
            f"(estimated cost EUR {engine_result.ets_cost_eur:,.2f})."
        )
        if engine_result.gap_sensitivity:
            gs = engine_result.gap_sensitivity
            lines.append(
                f"The unreconciled {gs['unreconciled_mt']:.1f} MT gap represents "
                f"{gs['gross_tco2']:.2f} tCO2 gross "
                f"(EUR {gs['eur_if_50pct_scope']:,.2f} at 50% scope to "
                f"EUR {gs['eur_if_100pct_scope']:,.2f} at 100% scope)."
            )

    lines.append("Note: This is a draft for operator and verifier review, not a verified emissions report.")
    summary = " ".join(lines)
    ok, count, unverified = verify_explanation_numbers(summary, engine_result)

    return ExplanationResult(
        summary=summary,
        citations=citations,
        numbers_verified=ok,
        verified_numbers_count=count,
        unverified_numbers=unverified,
        fallback_used=True,
        explanation_source="template_fallback",
    )


def generate_explanation(
    engine_result: EngineResult,
    client: genai.Client | None = None,
    use_live: bool = True,
) -> ExplanationResult:
    """Generate a plain-language explanation from EngineResult, enforcing code number-check."""
    active_client = client or (_get_client() if use_live else None)
    if active_client is None:
        return build_templated_explanation(engine_result)

    system_prompt = (PROMPTS_DIR / "explain.md").read_text(encoding="utf-8")
    # Redact raw_text_snippet before sending to Gemini to prevent secondary prompt injection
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
    payload = sanitized.model_dump_json(indent=2)
    citations = [ref for anom in engine_result.anomalies for ref in anom.refs]

    prompt = f"Explain these compliance engine results concisely:\n\n{payload}"
    for attempt in range(2):
        try:
            response = active_client.models.generate_content(
                model=MODEL_ID,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.0,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            text = (response.text or "").strip()
            ok, count, unverified = verify_explanation_numbers(text, engine_result)
            if ok and text:
                return ExplanationResult(
                    summary=text,
                    citations=citations,
                    numbers_verified=True,
                    verified_numbers_count=count,
                    unverified_numbers=[],
                    fallback_used=False,
                    explanation_source="gemini",
                )
            prompt = (
                f"Your previous draft contained numbers not present in EngineResult: {unverified}. "
                f"Rewrite using ONLY numbers from this JSON:\n\n{payload}"
            )
        except Exception:  # noqa: BLE001
            break

    return build_templated_explanation(engine_result)
