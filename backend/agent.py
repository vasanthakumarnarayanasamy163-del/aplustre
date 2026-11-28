"""Gemini function-calling compliance agent with 20s deterministic fallback."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

from google import genai
from google.genai import types

from engine import run_engine
from engine.emissions import calculate_emissions
from engine.ets import calculate_ets_cost
from engine.factors import DEFAULT_EUA_AS_OF, DEFAULT_EUA_PRICE_EUR, DEFAULT_REPORTING_YEAR
from engine.reconcile import reconcile_receipts
from engine.rob_check import check_date_gaps, check_rob_continuity
from models import AgentTraceStep, Anomaly, BunkerDelivery, EngineResult, NoonEntry

MODEL_ID = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
PROMPTS_DIR = Path(__file__).parent / "prompts"
AGENT_TIMEOUT_SECONDS = 8.0


def _get_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not api_key or api_key == "your_gemini_api_key_here":
        return None
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=8000,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )


def _run_fixed_pipeline(
    bdns: list[BunkerDelivery],
    log_entries: list[NoonEntry],
    extra_anomalies: list[Anomaly] | None = None,
    year: int = DEFAULT_REPORTING_YEAR,
    eua_price_eur: float = DEFAULT_EUA_PRICE_EUR,
    eua_as_of: str = DEFAULT_EUA_AS_OF,
    fallback_used: bool = True,
) -> tuple[EngineResult, list[AgentTraceStep]]:
    """Run all deterministic tools in fixed order and record the agent trace."""
    trace: list[AgentTraceStep] = []

    t0 = time.perf_counter()
    rec_anoms = reconcile_receipts(bdns, log_entries)
    trace.append(
        AgentTraceStep(
            tool_name="reconcile_receipts",
            inputs={"bdn_count": len(bdns), "log_count": len(log_entries)},
            outputs={"anomalies_found": len(rec_anoms), "types": [a.type for a in rec_anoms]},
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            fallback_used=fallback_used,
        )
    )

    t0 = time.perf_counter()
    rob_anoms = check_rob_continuity(log_entries)
    trace.append(
        AgentTraceStep(
            tool_name="check_rob_continuity",
            inputs={"log_count": len(log_entries)},
            outputs={"anomalies_found": len(rob_anoms)},
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            fallback_used=fallback_used,
        )
    )

    t0 = time.perf_counter()
    gap_anoms = check_date_gaps(log_entries)
    trace.append(
        AgentTraceStep(
            tool_name="check_date_gaps",
            inputs={"log_count": len(log_entries)},
            outputs={"anomalies_found": len(gap_anoms)},
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            fallback_used=fallback_used,
        )
    )

    t0 = time.perf_counter()
    em = calculate_emissions(log_entries)
    trace.append(
        AgentTraceStep(
            tool_name="calculate_emissions",
            inputs={"log_count": len(log_entries)},
            outputs={
                "emissions_tco2": em["emissions_tco2"],
                "in_scope_tco2": em["in_scope_tco2"],
            },
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            fallback_used=fallback_used,
        )
    )

    gap_mt = None
    gap_grade = "VLSFO"
    for a in rec_anoms:
        if a.type == "quantity_mismatch" and a.delta_mt is not None and a.logged_mt is not None:
            gap_mt = a.delta_mt
            gap_grade = a.fuel_grade or "VLSFO"
            break

    t0 = time.perf_counter()
    ets = calculate_ets_cost(
        in_scope_tco2=em["in_scope_tco2_raw"],
        year=year,
        eua_price_eur=eua_price_eur,
        gap_mt=gap_mt,
        gap_fuel_grade=gap_grade,
    )
    trace.append(
        AgentTraceStep(
            tool_name="calculate_ets_cost",
            inputs={"in_scope_tco2": em["in_scope_tco2"], "year": year, "eua_price_eur": eua_price_eur},
            outputs={"ets_cost_eur": ets["ets_cost_eur"], "has_gap_sensitivity": ets["gap_sensitivity"] is not None},
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            fallback_used=fallback_used,
        )
    )

    result = run_engine(
        bdns=bdns,
        log_entries=log_entries,
        extra_anomalies=extra_anomalies,
        year=year,
        eua_price_eur=eua_price_eur,
        eua_as_of=eua_as_of,
    )
    return result, trace


def run_compliance_agent(
    bdns: list[BunkerDelivery],
    log_entries: list[NoonEntry],
    extra_anomalies: list[Anomaly] | None = None,
    year: int = DEFAULT_REPORTING_YEAR,
    eua_price_eur: float = DEFAULT_EUA_PRICE_EUR,
    eua_as_of: str = DEFAULT_EUA_AS_OF,
    client: genai.Client | None = None,
    use_live_agent: bool = True,
) -> tuple[EngineResult, list[AgentTraceStep]]:
    """Run Gemini function-calling loop over engine tools; fall back to fixed pipeline on error/timeout."""
    active_client = client or (_get_client() if use_live_agent else None)
    if active_client is None:
        return _run_fixed_pipeline(
            bdns, log_entries, extra_anomalies, year, eua_price_eur, eua_as_of, fallback_used=True
        )

    def _safe_anoms(anoms: list[Anomaly]) -> list[dict[str, Any]]:
        return [
            {
                "id": a.id,
                "type": a.type,
                "severity": a.severity,
                "fuel_grade": a.fuel_grade,
                "date": a.date,
                "delta_mt": a.delta_mt,
                "delta_pct": a.delta_pct,
            }
            for a in anoms
        ]

    # Tool wrappers closing over validated inputs so Gemini sequences them without touching raw arithmetic
    def tool_reconcile_receipts() -> dict[str, Any]:
        """Compare BDN delivered quantities against ship log received quantities."""
        return {"anomalies": _safe_anoms(reconcile_receipts(bdns, log_entries))}

    def tool_check_rob_continuity() -> dict[str, Any]:
        """Check daily ROB continuity across the fuel log."""
        return {"anomalies": _safe_anoms(check_rob_continuity(log_entries))}

    def tool_check_date_gaps() -> dict[str, Any]:
        """Check for missing dates in the daily noon-report log."""
        return {"anomalies": _safe_anoms(check_date_gaps(log_entries))}

    def tool_calculate_emissions() -> dict[str, Any]:
        """Calculate total and EU-ETS in-scope CO2 emissions from the fuel log."""
        return calculate_emissions(log_entries)

    def tool_calculate_ets_cost(in_scope_tco2: float, gap_mt: float = 0.0) -> dict[str, Any]:
        """Calculate EU ETS allowance cost in EUR and optional BDN gap exposure."""
        return calculate_ets_cost(
            in_scope_tco2=in_scope_tco2,
            year=year,
            eua_price_eur=eua_price_eur,
            gap_mt=gap_mt if gap_mt != 0.0 else None,
        )

    tool_map = {
        "tool_reconcile_receipts": tool_reconcile_receipts,
        "tool_check_rob_continuity": tool_check_rob_continuity,
        "tool_check_date_gaps": tool_check_date_gaps,
        "tool_calculate_emissions": tool_calculate_emissions,
        "tool_calculate_ets_cost": tool_calculate_ets_cost,
    }

    system_prompt = (PROMPTS_DIR / "agent.md").read_text(encoding="utf-8")
    config = types.GenerateContentConfig(
        system_instruction=system_prompt,
        temperature=0.0,
        tools=list(tool_map.values()),
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )

    trace: list[AgentTraceStep] = []
    start = time.perf_counter()
    try:
        contents: list[Any] = [
            (
                "Run all carbon-compliance checks (reconcile receipts, ROB continuity, date gaps, emissions, ETS cost) "
                f"for {len(bdns)} BDN(s) and {len(log_entries)} noon log entries."
            )
        ]
        for _ in range(8):
            if (time.perf_counter() - start) > AGENT_TIMEOUT_SECONDS:
                raise TimeoutError("Agent loop exceeded 20s budget")

            response = active_client.models.generate_content(
                model=MODEL_ID,
                contents=contents,
                config=config,
            )
            if not response.function_calls or not response.candidates:
                break

            contents.append(response.candidates[0].content)
            fn_parts = []
            for call in response.function_calls:
                t0 = time.perf_counter()
                call_name = call.name or ""
                fn = tool_map.get(call_name)
                if fn is None:
                    out: dict[str, Any] = {"error": f"Unknown tool: {call_name}"}
                else:
                    args = dict(call.args or {})
                    out = fn(**args)  # type: ignore[operator]
                trace.append(
                    AgentTraceStep(
                        tool_name=call_name.replace("tool_", ""),
                        inputs=dict(call.args or {}),
                        outputs=out,
                        duration_ms=round((time.perf_counter() - t0) * 1000, 2),
                        fallback_used=False,
                    )
                )
                fn_parts.append(types.Part.from_function_response(name=call_name, response={"result": out}))
            contents.append(types.Content(role="user", parts=fn_parts))

        if not trace:
            raise RuntimeError("No tools were invoked by the agent")

        result = run_engine(
            bdns=bdns,
            log_entries=log_entries,
            extra_anomalies=extra_anomalies,
            year=year,
            eua_price_eur=eua_price_eur,
            eua_as_of=eua_as_of,
        )
        return result, trace
    except Exception:  # noqa: BLE001
        return _run_fixed_pipeline(
            bdns, log_entries, extra_anomalies, year, eua_price_eur, eua_as_of, fallback_used=True
        )
