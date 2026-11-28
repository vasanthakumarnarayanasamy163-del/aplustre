"""Pure-Python deterministic compliance engine."""

from engine.emissions import calculate_emissions
from engine.ets import calculate_ets_cost
from engine.factors import (
    DEFAULT_EUA_AS_OF,
    DEFAULT_EUA_PRICE_EUR,
    DEFAULT_REPORTING_YEAR,
    get_assumptions,
)
from engine.fueleu import calculate_fueleu_indicative
from engine.reconcile import reconcile_receipts
from engine.rob_check import check_date_gaps, check_rob_continuity
from models import Anomaly, BunkerDelivery, EngineResult, NoonEntry


def run_engine(
    bdns: list[BunkerDelivery],
    log_entries: list[NoonEntry],
    extra_anomalies: list[Anomaly] | None = None,
    year: int = DEFAULT_REPORTING_YEAR,
    eua_price_eur: float = DEFAULT_EUA_PRICE_EUR,
    eua_as_of: str = DEFAULT_EUA_AS_OF,
) -> EngineResult:
    """Run all deterministic reconciliation, ROB, date-gap, emissions, and ETS checks."""
    anomalies: list[Anomaly] = []
    if extra_anomalies:
        anomalies.extend(extra_anomalies)

    reconcile_anoms = reconcile_receipts(bdns, log_entries)
    date_gap_anoms = check_date_gaps(log_entries)
    rob_anoms = check_rob_continuity(log_entries)

    anomalies.extend(reconcile_anoms)
    anomalies.extend(date_gap_anoms)
    anomalies.extend(rob_anoms)

    emissions = calculate_emissions(log_entries)

    gap_mt: float | None = None
    gap_grade = "VLSFO"
    for anom in reconcile_anoms:
        if anom.type == "quantity_mismatch" and anom.delta_mt is not None:
            gap_mt = anom.delta_mt
            gap_grade = anom.fuel_grade or "VLSFO"
            break

    ets = calculate_ets_cost(
        in_scope_tco2=emissions["in_scope_tco2_raw"],
        year=year,
        eua_price_eur=eua_price_eur,
        gap_mt=gap_mt,
        gap_fuel_grade=gap_grade,
    )

    return EngineResult(
        anomalies=anomalies,
        emissions_tco2=emissions["emissions_tco2"],
        in_scope_tco2=emissions["in_scope_tco2"],
        ets_cost_eur=ets["ets_cost_eur"],
        consumption_by_grade=emissions["consumption_by_grade"],
        gap_sensitivity=ets["gap_sensitivity"],
        assumptions=get_assumptions(year=year, eua_price_eur=eua_price_eur, eua_as_of=eua_as_of),
        fueleu=calculate_fueleu_indicative(log_entries),
    )
