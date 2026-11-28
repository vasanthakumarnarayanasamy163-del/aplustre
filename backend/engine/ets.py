"""Deterministic EU ETS cost and BDN gap sensitivity calculation."""

from typing import Any

from engine.factors import (
    DEFAULT_EUA_PRICE_EUR,
    DEFAULT_REPORTING_YEAR,
    EMISSION_FACTORS_TCO2_PER_T,
    ETS_PHASE_IN_BY_YEAR,
)


def calculate_ets_cost(
    in_scope_tco2: float,
    year: int = DEFAULT_REPORTING_YEAR,
    eua_price_eur: float = DEFAULT_EUA_PRICE_EUR,
    gap_mt: float | None = None,
    gap_fuel_grade: str = "VLSFO",
) -> dict[str, Any]:
    """Calculate EU ETS allowance cost and optional BDN-gap financial exposure."""
    phase_in = ETS_PHASE_IN_BY_YEAR.get(year, 1.00)
    ets_cost_eur = round(in_scope_tco2 * phase_in * eua_price_eur, 2)

    gap_sensitivity: dict[str, Any] | None = None
    if gap_mt is not None and abs(gap_mt) > 0:
        abs_gap = abs(gap_mt)
        factor = EMISSION_FACTORS_TCO2_PER_T.get(
            gap_fuel_grade, EMISSION_FACTORS_TCO2_PER_T["VLSFO"]
        )
        gross_tco2 = round(abs_gap * factor, 2)
        gap_sensitivity = {
            "unreconciled_mt": round(abs_gap, 3),
            "fuel_grade": gap_fuel_grade,
            "gross_tco2": gross_tco2,
            "eur_if_50pct_scope": round(abs_gap * factor * 0.50 * phase_in * eua_price_eur, 2),
            "eur_if_100pct_scope": round(abs_gap * factor * 1.00 * phase_in * eua_price_eur, 2),
        }

    return {
        "year": year,
        "phase_in_pct": int(phase_in * 100),
        "eua_price_eur": eua_price_eur,
        "ets_cost_eur": ets_cost_eur,
        "gap_sensitivity": gap_sensitivity,
    }
