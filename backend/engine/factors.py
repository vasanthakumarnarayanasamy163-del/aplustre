"""Regulatory factors, scope weights, and configuration constants.

All constants carry source and last_verified metadata. Unverified placeholder
values are explicitly marked so the UI and report display UNVERIFIED.
"""

from models import Assumption

EMISSION_FACTORS_TCO2_PER_T: dict[str, float] = {
    "VLSFO": 3.151,
    "MGO": 3.206,
    "HSFO": 3.114,
    "LNG": 2.750,
    "OTHER": 3.151,
}

ETS_SCOPE_WEIGHTS: dict[str, float] = {
    "outside": 0.0,
    "extra_eu_in": 0.5,
    "extra_eu_out": 0.5,
    "intra_eu": 1.0,
    "at_berth_eu": 1.0,
}

ETS_PHASE_IN_BY_YEAR: dict[int, float] = {
    2024: 0.40,
    2025: 0.70,
    2026: 1.00,
    2027: 1.00,
}

DEFAULT_REPORTING_YEAR = 2026
DEFAULT_EUA_PRICE_EUR = 70.00
DEFAULT_EUA_AS_OF = "2026-03-01 (sample placeholder)"

RECONCILE_WARNING_PCT = 2.0
RECONCILE_CRITICAL_PCT = 4.0
ROB_TOLERANCE_MT = 0.1

# Basic indicative FuelEU Maritime constants (unverified placeholders)
FUELEU_TARGET_GCO2E_PER_MJ = 89.3368
FUELEU_VLSFO_INTENSITY_GCO2E_PER_MJ = 91.7
FUELEU_VLSFO_LCV_MJ_PER_T = 41000.0
FUELEU_PENALTY_EUR_PER_T_VLSFO_EQ = 2400.0


def get_assumptions(
    year: int = DEFAULT_REPORTING_YEAR,
    eua_price_eur: float = DEFAULT_EUA_PRICE_EUR,
    eua_as_of: str = DEFAULT_EUA_AS_OF,
) -> list[Assumption]:
    """Return all regulatory and pricing assumptions with verification metadata."""
    phase_in_pct = int(ETS_PHASE_IN_BY_YEAR.get(year, 1.00) * 100)
    return [
        Assumption(
            name="VLSFO Emission Factor (TtW)",
            value=EMISSION_FACTORS_TCO2_PER_T["VLSFO"],
            unit="tCO2/t",
            source="Sample factor (verify against EU MRV Reg 2015/757 Annex I)",
            last_verified="UNVERIFIED",
            verified=False,
        ),
        Assumption(
            name="MGO Emission Factor (TtW)",
            value=EMISSION_FACTORS_TCO2_PER_T["MGO"],
            unit="tCO2/t",
            source="Sample factor (verify against EU MRV Reg 2015/757 Annex I)",
            last_verified="UNVERIFIED",
            verified=False,
        ),
        Assumption(
            name="EU ETS Maritime Scope",
            value="0% non-EU, 50% extra-EU voyage, 100% EU berth / intra-EU",
            unit=None,
            source="EU ETS Directive 2003/87/EC Art. 3ga",
            last_verified="UNVERIFIED",
            verified=False,
        ),
        Assumption(
            name=f"EU ETS Phase-In ({year})",
            value=phase_in_pct,
            unit="%",
            source="EU ETS Directive 2003/87/EC Art. 3gb",
            last_verified="UNVERIFIED",
            verified=False,
        ),
        Assumption(
            name="EUA Carbon Price",
            value=eua_price_eur,
            unit="EUR/tCO2",
            source=f"Manual input (as of {eua_as_of})",
            last_verified=eua_as_of,
            verified=False,
        ),
    ]
