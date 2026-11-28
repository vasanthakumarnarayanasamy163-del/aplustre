"""Basic indicative FuelEU Maritime balance calculator (placeholder factors)."""

from typing import Any

from engine.factors import (
    ETS_SCOPE_WEIGHTS,
    FUELEU_PENALTY_EUR_PER_T_VLSFO_EQ,
    FUELEU_TARGET_GCO2E_PER_MJ,
    FUELEU_VLSFO_INTENSITY_GCO2E_PER_MJ,
    FUELEU_VLSFO_LCV_MJ_PER_T,
)
from models import NoonEntry


def calculate_fueleu_indicative(log_entries: list[NoonEntry]) -> dict[str, Any]:
    """Compute an indicative FuelEU Maritime compliance balance.

    Marked verified=False until well-to-wake factors are verified against Reg 2023/1805.
    """
    in_scope_mt = 0.0
    for entry in log_entries:
        consumed = entry.total_mt
        if consumed is None and any(
            v is not None for v in (entry.me_mt, entry.ae_mt, entry.boiler_mt)
        ):
            consumed = (entry.me_mt or 0.0) + (entry.ae_mt or 0.0) + (entry.boiler_mt or 0.0)
        consumed = consumed or 0.0
        weight = ETS_SCOPE_WEIGHTS.get(entry.leg or "outside", 0.0)
        in_scope_mt += consumed * weight

    energy_mj = in_scope_mt * FUELEU_VLSFO_LCV_MJ_PER_T
    balance_gco2e = (FUELEU_TARGET_GCO2E_PER_MJ - FUELEU_VLSFO_INTENSITY_GCO2E_PER_MJ) * energy_mj
    deficit_t_vlsfo_eq = max(0.0, -balance_gco2e / (FUELEU_VLSFO_INTENSITY_GCO2E_PER_MJ * FUELEU_VLSFO_LCV_MJ_PER_T))
    indicative_penalty_eur = round(deficit_t_vlsfo_eq * FUELEU_PENALTY_EUR_PER_T_VLSFO_EQ, 2)

    return {
        "verified": False,
        "status": "UNVERIFIED (indicative placeholder factors)",
        "energy_in_scope_mj": round(energy_mj, 2),
        "target_intensity_gco2e_mj": FUELEU_TARGET_GCO2E_PER_MJ,
        "actual_intensity_gco2e_mj": FUELEU_VLSFO_INTENSITY_GCO2E_PER_MJ,
        "balance_tco2e": round(balance_gco2e / 1_000_000.0, 2),
        "indicative_penalty_eur": indicative_penalty_eur,
    }
