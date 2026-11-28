"""Deterministic CO2 emissions and EU ETS scope calculation."""

from collections import defaultdict
from typing import Any

from engine.factors import EMISSION_FACTORS_TCO2_PER_T, ETS_SCOPE_WEIGHTS
from models import NoonEntry


def calculate_emissions(
    log_entries: list[NoonEntry],
    scope_rules: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Compute total and EU-ETS in-scope tCO2 from normalized noon entries."""
    weights = scope_rules or ETS_SCOPE_WEIGHTS
    consumption_by_grade: dict[str, dict[str, float]] = defaultdict(
        lambda: {"extra_eu_voyage": 0.0, "at_berth_eu": 0.0, "outside_scope": 0.0}
    )

    total_tco2_raw = 0.0
    in_scope_tco2_raw = 0.0

    for entry in log_entries:
        consumed = entry.total_mt
        if consumed is None and any(
            v is not None for v in (entry.me_mt, entry.ae_mt, entry.boiler_mt)
        ):
            consumed = (entry.me_mt or 0.0) + (entry.ae_mt or 0.0) + (entry.boiler_mt or 0.0)
        if consumed is None or consumed <= 0:
            continue

        grade = entry.fuel_grade
        factor = EMISSION_FACTORS_TCO2_PER_T.get(grade, EMISSION_FACTORS_TCO2_PER_T["OTHER"])
        leg = entry.leg or "outside"
        weight = weights.get(leg, 0.0)

        if leg in ("extra_eu_in", "extra_eu_out"):
            consumption_by_grade[grade]["extra_eu_voyage"] = round(
                consumption_by_grade[grade]["extra_eu_voyage"] + consumed, 3
            )
        elif leg in ("at_berth_eu", "intra_eu"):
            consumption_by_grade[grade]["at_berth_eu"] = round(
                consumption_by_grade[grade]["at_berth_eu"] + consumed, 3
            )
        else:
            consumption_by_grade[grade]["outside_scope"] = round(
                consumption_by_grade[grade]["outside_scope"] + consumed, 3
            )

        tco2 = consumed * factor
        total_tco2_raw += tco2
        in_scope_tco2_raw += tco2 * weight

    return {
        "consumption_by_grade": dict(consumption_by_grade),
        "total_tco2_raw": total_tco2_raw,
        "in_scope_tco2_raw": in_scope_tco2_raw,
        "emissions_tco2": round(total_tco2_raw, 2),
        "in_scope_tco2": round(in_scope_tco2_raw, 2),
    }
