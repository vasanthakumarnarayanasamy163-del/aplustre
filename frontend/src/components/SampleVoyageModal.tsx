import { useEffect } from "react"
import { ArrowRight, Ship, X } from "lucide-react"

export interface SampleScenario {
  id: string
  title: string
  vessel: string
  route: string
  period: string
  demonstrates: string
}

const PRODUCTION_SCENARIOS: SampleScenario[] = [
  {
    id: "set_b_mismatch",
    title: "Chennai to Rotterdam — 50 MT fuel mismatch",
    vessel: "MV Chennai Star",
    route: "IN MAA → NL RTM",
    period: "01 Mar – 19 Mar 2026",
    demonstrates:
      "Demonstrates deterministic BDN vs. noon-report reconciliation flagging a -50.0 MT (-5.0%) VLSFO discrepancy and EU ETS exposure.",
  },
  {
    id: "set_a_clean",
    title: "Chennai to Rotterdam — clean voyage",
    vessel: "MV Chennai Star",
    route: "IN MAA → NL RTM",
    period: "01 Mar – 19 Mar 2026",
    demonstrates:
      "Baseline compliant voyage where BDN receipts, daily tank soundings, ROB continuity, and UTC dates reconcile within tolerance.",
  },
  {
    id: "set_c_messy",
    title: "Scanned BDN in kg with comma-separated log",
    vessel: "MV Pacific Trader",
    route: "SG SIN → NL RTM",
    period: "02 Mar – 18 Mar 2026",
    demonstrates:
      "Shows automatic kg-to-MT normalization (998,450 kg → 998.45 MT), low-confidence scan flagging, and European decimal CSV parsing.",
  },
]

const QA_SCENARIOS: SampleScenario[] = [
  {
    id: "set_d_injection",
    title: "Untrusted remarks isolation check",
    vessel: "MV Meridian",
    route: "QA Fixture",
    period: "Mar 2026",
    demonstrates: "Verifies instruction-like text in BDN remarks is isolated from extracted quantities.",
  },
  {
    id: "set_e_subtle",
    title: "Missing noon report & +4.5 MT ROB drift",
    vessel: "MV Meridian",
    route: "QA Fixture",
    period: "Mar 2026",
    demonstrates: "Verifies date-gap detection (2026-03-12) and subtle ROB continuity warning (+4.5 MT).",
  },
]

interface SampleVoyageModalProps {
  open: boolean
  onClose: () => void
  onSelect: (setId: string) => void
}

export function SampleVoyageModal({ open, onClose, onSelect }: SampleVoyageModalProps) {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  const showQa =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("qa") === "1"
  const scenarios = showQa
    ? [...PRODUCTION_SCENARIOS, ...QA_SCENARIOS]
    : PRODUCTION_SCENARIOS

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sample-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1F44]/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--vl-surface)] border border-[var(--vl-border)] rounded-2xl shadow-[0_12px_32px_rgba(16,24,40,0.18)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--vl-border)]">
          <div>
            <h2
              id="sample-modal-title"
              className="text-base font-semibold text-[var(--vl-ink)]"
            >
              Try with a sample voyage
            </h2>
            <p className="text-xs text-[var(--vl-ink-secondary)] mt-0.5">
              Select a pre-recorded maritime voyage bundle to inspect extraction, reconciliation, and EU ETS cost calculation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sample voyage modal"
            className="p-1.5 rounded-lg text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)] hover:bg-[var(--vl-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)]"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-6 space-y-3 max-h-[70vh] overflow-y-auto">
          {scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                onClose()
                onSelect(s.id)
              }}
              className="w-full text-left bg-[var(--vl-surface)] border border-[var(--vl-border)] hover:border-[var(--vl-accent)] rounded-xl p-4 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--vl-ink-secondary)]">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--vl-ink)]">
                      <Ship className="h-3.5 w-3.5 text-[var(--vl-accent)]" strokeWidth={1.5} />
                      {s.vessel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{s.route}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{s.period}</span>
                  </div>
                  <div className="text-sm font-semibold text-[var(--vl-ink)] group-hover:text-[var(--vl-accent)]">
                    {s.title}
                  </div>
                  <p className="text-xs text-[var(--vl-ink-secondary)] leading-relaxed">
                    {s.demonstrates}
                  </p>
                </div>
                <ArrowRight
                  className="h-4 w-4 text-[var(--vl-ink-secondary)] group-hover:text-[var(--vl-accent)] shrink-0 mt-1"
                  strokeWidth={1.5}
                />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
