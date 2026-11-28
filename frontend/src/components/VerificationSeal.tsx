import { useEffect, useState } from "react"
import { AlertCircle, AlertTriangle, Check, ChevronDown, ChevronUp, FileText } from "lucide-react"
import type { Anomaly, SourceRef } from "@/types/compliance"

interface VerificationSealProps {
  anomalies: Anomaly[]
  onInspectSource: (ref: SourceRef) => void
}

interface SealCheckItem {
  id: string
  label: string
  tolerance: string
  status: "pass" | "warning" | "critical"
  detail?: string
  refs: SourceRef[]
}

export function VerificationSeal({ anomalies, onInspectSource }: VerificationSealProps) {
  const [expanded, setExpanded] = useState(false)
  const [tickCount, setTickCount] = useState<number>(0)

  const criticals = anomalies.filter((a) => a.severity === "critical")
  const warnings = anomalies.filter((a) => a.severity === "warning")

  const reconcileAnom = anomalies.find((a) => a.type === "quantity_mismatch")
  const robAnom = anomalies.find((a) => a.type === "rob_inconsistency")
  const dateAnom = anomalies.find((a) => a.type === "date_gap")
  const missingAnom = anomalies.find((a) => a.type === "missing_field" && a.severity !== "info")

  const checks: SealCheckItem[] = [
    {
      id: "bdn",
      label: "BDN receipts",
      tolerance: "Reconciled within 0.5% tolerance",
      status: reconcileAnom
        ? reconcileAnom.severity === "critical"
          ? "critical"
          : "warning"
        : "pass",
      detail: reconcileAnom?.message,
      refs: reconcileAnom?.refs ?? [],
    },
    {
      id: "soundings",
      label: "Noon-report soundings",
      tolerance: "Logged fuel receipts cross-checked",
      status: missingAnom ? "warning" : "pass",
      detail: missingAnom?.message,
      refs: missingAnom?.refs ?? [],
    },
    {
      id: "rob",
      label: "ROB continuity",
      tolerance: "Daily tank balance within ±0.1 MT",
      status: robAnom ? "warning" : "pass",
      detail: robAnom?.message,
      refs: robAnom?.refs ?? [],
    },
    {
      id: "dates",
      label: "Daily dates",
      tolerance: "Continuous UTC noon sequence",
      status: dateAnom ? "warning" : "pass",
      detail: dateAnom?.message,
      refs: dateAnom?.refs ?? [],
    },
  ]

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      setTickCount(4)
      return
    }
    setTickCount(0)
    const timers = [1, 2, 3, 4].map((n) =>
      window.setTimeout(() => setTickCount(n), n * 140),
    )
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [anomalies])

  const isStamping = tickCount < 4
  const overallVariant: "clean" | "warning" | "critical" =
    criticals.length > 0 ? "critical" : warnings.length > 0 ? "warning" : "clean"

  const borderStyle =
    overallVariant === "critical"
      ? "border-[#FCA5A5] bg-[#FEF2F2]"
      : overallVariant === "warning"
        ? "border-[#FCD34D] bg-[#FFFBEB]"
        : "border-[#A7F3D0] bg-[#ECFDF5]"

  const textColor =
    overallVariant === "critical"
      ? "text-[#991B1B]"
      : overallVariant === "warning"
        ? "text-[#92400E]"
        : "text-[#065F46]"

  const headline =
    overallVariant === "critical"
      ? `${criticals.length} Critical Finding${criticals.length > 1 ? "s" : ""} — Review Required`
      : overallVariant === "warning"
        ? `${warnings.length} Verification Warning${warnings.length > 1 ? "s" : ""} Flagged`
        : "No Anomalies Detected — Clean Voyage"

  return (
    <section
      aria-live="polite"
      aria-label="Voyage verification seal"
      className={`rounded-2xl border px-5 py-3.5 transition-colors duration-200 ${borderStyle}`}
    >
      {isStamping ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#0B1F44]">
            {checks.map((c, idx) => {
              const done = idx < tickCount
              return (
                <span
                  key={c.id}
                  className={`inline-flex items-center gap-1.5 transition-opacity duration-150 ${
                    done ? "opacity-100" : "opacity-35"
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${
                      done ? "bg-[#0E9F6E] text-white" : "border border-[#98A2B3]"
                    }`}
                  >
                    {done && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                  </span>
                  {c.label}
                </span>
              )
            })}
          </div>
          <span className="text-xs font-medium text-[#475467]">Stamping ledger checks…</span>
        </div>
      ) : (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {overallVariant === "critical" ? (
                <AlertCircle className="h-4.5 w-4.5 text-[#B91C1C] shrink-0" strokeWidth={1.75} />
              ) : overallVariant === "warning" ? (
                <AlertTriangle className="h-4.5 w-4.5 text-[#B45309] shrink-0" strokeWidth={1.75} />
              ) : (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0E9F6E] text-white shrink-0">
                  <Check className="h-3 w-3" strokeWidth={2.5} />
                </span>
              )}
              <span className={`text-sm font-semibold ${textColor}`}>{headline}</span>
              <span className="hidden sm:inline text-xs text-[#475467]">
                · 4 deterministic checks applied
              </span>
            </div>

            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F44] hover:text-[#1558B0] px-2.5 py-1.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1558B0] min-h-[36px]"
            >
              View checks
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
            </button>
          </div>

          {expanded && (
            <div className="mt-3 pt-3 border-t border-[#E4E7EC]/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {checks.map((c) => (
                <div
                  key={c.id}
                  className="bg-white border border-[#E4E7EC] rounded-xl px-3.5 py-2.5 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B1F44]">
                      {c.status === "pass" ? (
                        <Check className="h-3.5 w-3.5 text-[#0E9F6E]" strokeWidth={2.2} />
                      ) : c.status === "critical" ? (
                        <AlertCircle className="h-3.5 w-3.5 text-[#B91C1C]" strokeWidth={1.75} />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" strokeWidth={1.75} />
                      )}
                      {c.label}
                    </span>
                    <span className="text-[11px] text-[#475467]">{c.tolerance}</span>
                  </div>
                  {c.detail && (
                    <p className="text-xs text-[#475467] leading-snug">{c.detail}</p>
                  )}
                  {c.refs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {c.refs.map((r, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onInspectSource(r)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1558B0] hover:underline"
                        >
                          <FileText className="h-3 w-3" strokeWidth={1.5} />
                          {r.source_document} ({r.source_location})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {!expanded && (criticals.length > 0 || warnings.length > 0) && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {[...criticals, ...warnings].slice(0, 3).map((a) =>
                a.refs.slice(0, 2).map((r, i) => (
                  <button
                    key={`${a.id}-${i}`}
                    type="button"
                    onClick={() => onInspectSource(r)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium bg-white border border-[#E4E7EC] text-[#0B1F44] hover:border-[#1558B0] hover:text-[#1558B0] px-3 py-1 rounded-lg transition-colors"
                  >
                    <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Inspect {r.source_document} ({r.source_location})
                  </button>
                )),
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
