import { useEffect, useRef, useState } from "react"
import { Check, Info, X } from "lucide-react"
import type { EngineResult } from "@/types/compliance"

interface KpiCardsProps {
  engineResult: EngineResult
  euaPrice: number
  reportingYear: number
  calculatedAt?: string
  onOpenTrustPanel?: () => void
}

function useCountUp(target: number, durationMs = 280): number {
  const [display, setDisplay] = useState<number>(() => target)
  const prevTargetRef = useRef<number>(target)

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      prevTargetRef.current = target
      return
    }
    const startVal = prevTargetRef.current === target ? 0 : prevTargetRef.current
    prevTargetRef.current = target
    const start = performance.now()
    let raf = 0

    function tick(now: number) {
      const elapsed = now - start
      const t = Math.min(1, elapsed / durationMs)
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -8 * t)
      setDisplay(startVal + (target - startVal) * eased)
      if (t < 1) {
        raf = window.requestAnimationFrame(tick)
      }
    }

    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [target, durationMs])

  return display
}

type AuditCardId = "cost" | "emissions" | "gap" | null
type ReceiptTermId = "scope" | "phase" | "eua" | null

export function KpiCards({
  engineResult,
  euaPrice,
  reportingYear,
  calculatedAt = "2026-03-19 14:30 UTC",
  onOpenTrustPanel,
}: KpiCardsProps) {
  const [openAudit, setOpenAudit] = useState<AuditCardId>(null)
  const [activeTerm, setActiveTerm] = useState<ReceiptTermId>(null)

  const totalTco2 = engineResult.emissions_tco2
  const inScopeTco2 = engineResult.in_scope_tco2
  const outScopeTco2 = Math.max(0, totalTco2 - inScopeTco2)
  const scopePct = totalTco2 > 0 ? (inScopeTco2 / totalTco2) * 100 : 0

  const phaseInPct =
    reportingYear <= 2024 ? 40 : reportingYear === 2025 ? 70 : 100

  const hasGap = Boolean(engineResult.gap_sensitivity)
  const gapLow = engineResult.gap_sensitivity?.eur_if_50pct_scope ?? 0
  const gapHigh = engineResult.gap_sensitivity?.eur_if_100pct_scope ?? 0
  const gapFillPct =
    hasGap && engineResult.ets_cost_eur > 0
      ? Math.min(100, Math.max(12, (gapHigh / engineResult.ets_cost_eur) * 100))
      : 0

  const animCost = useCountUp(engineResult.ets_cost_eur)
  const animEmissions = useCountUp(totalTco2)
  const animGapLow = useCountUp(gapLow)
  const animGapHigh = useCountUp(gapHigh)

  const costParts = animCost
    .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split(".")
  const costWhole = costParts[0] ?? "0"
  const costFrac = costParts[1] ?? "00"

  const phaseSteps = [
    { year: 2024, pct: 40 },
    { year: 2025, pct: 70 },
    { year: 2026, pct: 100 },
  ]

  const receiptNotes: Record<Exclude<ReceiptTermId, null>, string> = {
    scope: `EU ETS scope: ${inScopeTco2.toLocaleString()} tCO2 (50% extra-EU voyage, 100% EU berth, 0% outside). Source: EU ETS Directive 2003/87/EC Art. 3ga.`,
    phase: `${reportingYear} phase-in: ${phaseInPct}% of in-scope emissions require EUA surrender. Source: EC Directive 2003/87/EC Art. 3gb.`,
    eua: `EUA price: EUR ${euaPrice.toFixed(2)} / tCO2 (Manual / sample reference as of 12 Jan 2026).`,
  }

  return (
    <div className="space-y-4">
      {/* Asymmetric 3-Column Grid: Hero Cost (2x) + 2 Satellites (1x each) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 items-stretch">
        {/* HERO: Estimated EU ETS Cost (2 columns) */}
        <article
          data-figure-key="cost"
          className="lg:col-span-2 bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-5 shadow-[var(--vl-shadow)] flex flex-col justify-between aw-reveal-1"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[01]</span>
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--vl-ink-secondary)] whitespace-nowrap">
                  Estimated EU ETS Cost
                </h2>
                <button
                  type="button"
                  aria-label="How Estimated EU ETS Cost is calculated"
                  aria-expanded={openAudit === "cost"}
                  onClick={() => setOpenAudit((v) => (v === "cost" ? null : "cost"))}
                  className="p-1 rounded-md text-[var(--vl-ink-secondary)] hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)]"
                >
                  <Info className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
              <span className="font-mono text-[11px] font-medium text-[var(--vl-ink-secondary)] tabular-nums whitespace-nowrap">
                {reportingYear} · {phaseInPct}% phase-in
              </span>
            </div>

            {/* 52px Hero Display Figure */}
            <div className="mt-2.5 flex items-baseline gap-2 tabular-nums tracking-[-0.04em] text-[var(--vl-ink)]">
              <span className="font-mono text-base sm:text-lg font-medium text-[var(--vl-ink-secondary)] tracking-normal">
                EUR
              </span>
              <span className="text-[42px] sm:text-[52px] leading-none font-semibold">
                {costWhole}
                <span className="text-2xl sm:text-[26px] font-medium text-[var(--vl-ink-secondary)]">
                  .{costFrac}
                </span>
              </span>
            </div>

            {/* Interactive One-Line Receipt */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--vl-ink-secondary)] tabular-nums">
              <button
                type="button"
                onMouseEnter={() => setActiveTerm("scope")}
                onFocus={() => setActiveTerm("scope")}
                onClick={() => setActiveTerm((v) => (v === "scope" ? null : "scope"))}
                className="underline decoration-dotted underline-offset-4 hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded px-0.5 font-medium text-[var(--vl-ink)]"
              >
                {inScopeTco2.toLocaleString()} tCO2
              </button>
              <span aria-hidden="true">&times;</span>
              <button
                type="button"
                onMouseEnter={() => setActiveTerm("phase")}
                onFocus={() => setActiveTerm("phase")}
                onClick={() => setActiveTerm((v) => (v === "phase" ? null : "phase"))}
                className="underline decoration-dotted underline-offset-4 hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded px-0.5 font-medium text-[var(--vl-ink)]"
              >
                {phaseInPct}% phase-in ({reportingYear})
              </button>
              <span aria-hidden="true">&times;</span>
              <button
                type="button"
                onMouseEnter={() => setActiveTerm("eua")}
                onFocus={() => setActiveTerm("eua")}
                onClick={() => setActiveTerm((v) => (v === "eua" ? null : "eua"))}
                className="underline decoration-dotted underline-offset-4 hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded px-0.5 font-medium text-[var(--vl-ink)]"
              >
                EUR {euaPrice.toFixed(2)} EUA
              </button>
            </div>

            {activeTerm && (
              <div
                role="status"
                className="mt-2 text-xs text-[var(--vl-ink-secondary)] bg-[var(--vl-surface-muted)] border border-[var(--vl-border)] rounded-lg px-3 py-1.5"
              >
                {receiptNotes[activeTerm]}
              </div>
            )}
          </div>

          {/* Phase-In Timeline (40% -> 70% -> 100%) */}
          <div className="mt-4 pt-3.5 border-t border-[var(--vl-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[11px] text-[var(--vl-ink-secondary)]">
              EC Dir. 2003/87/EC · Phase-In
            </span>
            <div className="flex items-center gap-1.5 tabular-nums font-mono">
              {phaseSteps.map((st, idx) => {
                const isCurrent =
                  st.year === reportingYear || (reportingYear >= 2026 && st.year === 2026)
                return (
                  <span key={st.year} className="inline-flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        isCurrent
                          ? "bg-[#0E1729] text-white"
                          : "bg-[var(--vl-surface-muted)] text-[var(--vl-ink-secondary)] border border-[var(--vl-border)]"
                      }`}
                    >
                      {st.year}: {st.pct}%
                    </span>
                    {idx < phaseSteps.length - 1 && (
                      <span className="text-[var(--vl-ink-secondary)]" aria-hidden="true">
                        &rarr;
                      </span>
                    )}
                  </span>
                )
              })}
            </div>
          </div>
        </article>

        {/* SATELLITE 1: Total Voyage Emissions */}
        <article
          data-figure-key="emissions"
          className="lg:col-span-1 bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-5 shadow-[var(--vl-shadow)] flex flex-col justify-between aw-reveal-2"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[02]</span>
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--vl-ink-secondary)] whitespace-nowrap">
                  Emissions
                </h2>
                <button
                  type="button"
                  aria-label="How Total Voyage Emissions is calculated"
                  aria-expanded={openAudit === "emissions"}
                  onClick={() => setOpenAudit((v) => (v === "emissions" ? null : "emissions"))}
                  className="p-0.5 rounded text-[var(--vl-ink-secondary)] hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)]"
                >
                  <Info className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[var(--vl-accent)] tabular-nums whitespace-nowrap shrink-0">
                {scopePct.toFixed(1)}% in scope
              </span>
            </div>

            <div className="mt-2.5 text-[28px] leading-tight font-semibold text-[var(--vl-ink)] tabular-nums tracking-[-0.03em]">
              {animEmissions.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{" "}
              <span className="font-mono text-xs font-medium text-[var(--vl-ink-secondary)]">
                tCO2
              </span>
            </div>

            {/* In-Scope vs Out-of-Scope Split Bar */}
            <div className="mt-3.5 space-y-2">
              <div
                className="h-2 w-full rounded-sm bg-[#E9EAEE] overflow-hidden flex"
                role="img"
                aria-label={`${scopePct.toFixed(1)}% in EU ETS scope, ${(100 - scopePct).toFixed(1)}% out of scope`}
              >
                <div
                  className="h-full bg-[var(--vl-accent)] transition-all duration-300"
                  style={{ width: `${scopePct}%` }}
                />
              </div>
              <div className="text-xs text-[var(--vl-ink-secondary)] tabular-nums leading-relaxed">
                <span className="font-semibold text-[var(--vl-ink)]">
                  {inScopeTco2.toLocaleString()}
                </span>{" "}
                in scope ·{" "}
                <span className="font-semibold text-[var(--vl-ink)]">
                  {outScopeTco2.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>{" "}
                out
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[var(--vl-border)] font-mono text-[10px] text-[var(--vl-ink-secondary)]">
            50% extra-EU · 100% EU berth · 0% outside
          </div>
        </article>

        {/* SATELLITE 2: BDN Gap Exposure */}
        <article
          data-figure-key="gap"
          className="lg:col-span-1 bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-5 shadow-[var(--vl-shadow)] flex flex-col justify-between aw-reveal-3"
        >
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[03]</span>
                <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--vl-ink-secondary)] whitespace-nowrap">
                  BDN Gap
                </h2>
                <button
                  type="button"
                  aria-label="How BDN Gap Exposure is calculated"
                  aria-expanded={openAudit === "gap"}
                  onClick={() => setOpenAudit((v) => (v === "gap" ? null : "gap"))}
                  className="p-0.5 rounded text-[var(--vl-ink-secondary)] hover:text-[var(--vl-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)]"
                >
                  <Info className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
              {hasGap ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded border border-[#FECACA] text-[10px] font-mono font-semibold uppercase tracking-wider bg-[var(--vl-danger-bg)] text-[var(--vl-danger)] whitespace-nowrap shrink-0">
                  Dispute Risk
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#A7F3D0] text-[10px] font-mono font-semibold uppercase tracking-wider bg-[var(--vl-success-bg)] text-[var(--vl-success)] whitespace-nowrap shrink-0">
                  <Check className="h-3 w-3" strokeWidth={2.2} />
                  Reconciled
                </span>
              )}
            </div>

            <div
              className={`mt-2.5 text-[28px] leading-tight font-semibold tabular-nums tracking-[-0.03em] ${
                hasGap ? "text-[var(--vl-danger)]" : "text-[var(--vl-ink)]"
              }`}
            >
              {hasGap ? (
                <>
                  <span className="font-mono text-xs font-medium text-[var(--vl-ink-secondary)] mr-1">
                    EUR
                  </span>
                  {animGapLow.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  <span className="text-base font-medium text-[var(--vl-ink-secondary)]">
                    {" "}
                    –{" "}
                    {animGapHigh.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-mono text-xs font-medium text-[var(--vl-ink-secondary)] mr-1">
                    EUR
                  </span>
                  0.00
                </>
              )}
            </div>

            {/* Bar fills ONLY when there is a gap; neutral/empty at EUR 0.00 */}
            <div className="mt-3.5 space-y-2">
              <div className="h-2 w-full rounded-sm bg-[#E9EAEE] overflow-hidden">
                {hasGap && (
                  <div
                    className="h-full bg-[var(--vl-danger)] transition-all duration-300"
                    style={{ width: `${gapFillPct}%` }}
                  />
                )}
              </div>
              <p className="text-xs text-[var(--vl-ink-secondary)] leading-relaxed">
                {engineResult.gap_sensitivity
                  ? `${engineResult.gap_sensitivity.unreconciled_mt} MT unreconciled (${engineResult.gap_sensitivity.gross_tco2} tCO2 gross)`
                  : "Soundings match BDN within 0.5% tolerance."}
              </p>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[var(--vl-border)] font-mono text-[10px] text-[var(--vl-ink-secondary)]">
            {hasGap ? "50% voyage to 100% EU berth range" : "BDN receipts vs. tank soundings"}
          </div>
        </article>
      </div>

      {/* "Show your work" Audit Popover / Drawer */}
      {openAudit && (
        <div
          role="region"
          aria-label="Calculation audit details"
          className="bg-[var(--vl-surface)] border border-[var(--vl-border)] rounded-2xl p-5 shadow-[var(--vl-shadow)]"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5 text-xs">
              <div className="font-semibold text-[var(--vl-ink)] uppercase tracking-[0.06em]">
                How Calculated —{" "}
                {openAudit === "cost"
                  ? "Estimated EU ETS Cost"
                  : openAudit === "emissions"
                    ? "Total Voyage Emissions"
                    : "BDN Gap Exposure"}
              </div>
              <div className="text-[var(--vl-ink)] font-medium">
                {openAudit === "cost" &&
                  `ETS_cost = in_scope_tCO2 (${inScopeTco2.toLocaleString()}) × phase_in (${phaseInPct}%) × EUA_price (EUR ${euaPrice.toFixed(2)}) = EUR ${engineResult.ets_cost_eur.toLocaleString()}`}
                {openAudit === "emissions" &&
                  `tCO2 = Σ(fuel_consumed_mt × emission_factor_tCO2_per_t) = ${totalTco2.toLocaleString()} tCO2 (${inScopeTco2.toLocaleString()} tCO2 in EU ETS scope)`}
                {openAudit === "gap" &&
                  (engineResult.gap_sensitivity
                    ? `Gap = (logged_received_mt - bdn_delivered_mt) = ${engineResult.gap_sensitivity.unreconciled_mt} MT → ${engineResult.gap_sensitivity.gross_tco2} tCO2 gross × (50%..100%) × EUR ${euaPrice.toFixed(2)}`
                    : "Gap = logged_received_mt - bdn_delivered_mt (tolerance ±0.5% / ±2.0% warning, ±4.0% critical) → EUR 0.00")}
              </div>
              <div className="text-[var(--vl-ink-secondary)]">
                Data source: BDN PDF receipts &amp; daily noon-report fuel log · Last calculated at{" "}
                <span className="font-medium text-[var(--vl-ink)]">{calculatedAt}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenTrustPanel && (
                <button
                  type="button"
                  onClick={onOpenTrustPanel}
                  className="text-xs font-semibold text-[var(--vl-accent)] hover:underline px-2 py-1"
                >
                  Open Trust Panel &rarr;
                </button>
              )}
              <button
                type="button"
                aria-label="Close calculation details"
                onClick={() => setOpenAudit(null)}
                className="p-1.5 rounded-lg text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)] hover:bg-[var(--vl-surface-muted)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
