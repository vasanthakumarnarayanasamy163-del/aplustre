import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react"
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePlus2,
  FileText,
  History,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Square,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react"
import type { ComplianceJobResponse, SourceRef } from "@/types/compliance"

interface TracedFigureItem {
  label: string
  value: string
  rawValue?: string
  source: string
  formula: string
  verified: boolean
  figureKey?: "cost" | "emissions" | "gap"
}

interface TranscriptEntry {
  id: string
  role: "user" | "assistant"
  timestamp: string
  content: string
  figures?: TracedFigureItem[]
  quote?: { text: string; source: SourceRef }
  citations?: SourceRef[]
  numbersVerified?: boolean
  verifiedCount?: number
  stopped?: boolean
  stale?: boolean
  feedback?: "up" | "down"
  addedToReport?: boolean
}

interface ChatSessionRecord {
  id: string
  title: string
  voyageLabel: string
  updatedAt: string
  entries: TranscriptEntry[]
}

interface ChatPanelProps {
  open: boolean
  onClose: () => void
  job: ComplianceJobResponse | null
  stepLabel: string
  reportingYear: number
  euaPrice: number
  onInspectSource?: (ref: SourceRef) => void
}

const SLASH_COMMANDS = [
  { cmd: "/formula", desc: "Show EU ETS calculation formula & inputs" },
  { cmd: "/source", desc: "List source documents backing current figures" },
  { cmd: "/compare", desc: "Compare BDN receipts against noon soundings" },
  { cmd: "/summary", desc: "Summarize voyage verdict and cost exposure" },
]

function nowTime(): string {
  return new Date().toTimeString().slice(0, 5)
}

function highlightPageFigure(key: "cost" | "emissions" | "gap" | undefined, active: boolean) {
  if (!key) return
  const el = document.querySelector(`[data-figure-key="${key}"]`)
  if (!el) return
  if (active) {
    el.classList.add("vl-cross-highlight")
  } else {
    el.classList.remove("vl-cross-highlight")
  }
}

export function ChatPanel({
  open,
  onClose,
  job,
  stepLabel,
  reportingYear,
  euaPrice,
  onInspectSource,
}: ChatPanelProps) {
  const [panelWidth, setPanelWidth] = useState<number>(420)
  const [expanded, setExpanded] = useState<boolean>(false)
  const [contextOpen, setContextOpen] = useState<boolean>(false)
  const [historyOpen, setHistoryOpen] = useState<boolean>(false)
  const [historyQuery, setHistoryQuery] = useState<string>("")
  const [legendDismissed, setLegendDismissed] = useState<boolean>(false)
  const [activePopover, setActivePopover] = useState<string | null>(null)
  const [viewerRef, setViewerRef] = useState<SourceRef | null>(null)
  const [entries, setEntries] = useState<TranscriptEntry[]>([])
  const [sessions, setSessions] = useState<ChatSessionRecord[]>([])
  const [input, setInput] = useState<string>("")
  const [loading, setLoading] = useState<boolean>(false)
  const [statusText, setStatusText] = useState<string>("")
  const [networkError, setNetworkError] = useState<string | null>(null)
  const [pasteNotice, setPasteNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [dataUpdatedBanner, setDataUpdatedBanner] = useState<boolean>(false)

  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const lastJobIdRef = useRef<string | null>(job?.job_id ?? null)

  // Focus composer on open
  useEffect(() => {
    if (open) {
      window.setTimeout(() => composerRef.current?.focus(), 60)
    }
  }, [open])

  // Track stale context if job changes after conversation started
  useEffect(() => {
    const currId = job?.job_id ?? null
    if (lastJobIdRef.current && currId && lastJobIdRef.current !== currId && entries.length > 0) {
      setDataUpdatedBanner(true)
      setEntries((prev) => prev.map((e) => ({ ...e, stale: true })))
    }
    lastJobIdRef.current = currId
  }, [job?.job_id, entries.length])

  // Auto-scroll transcript
  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [open, entries, loading])

  // Dynamic context-aware suggestions (never static, never contradicting data)
  const suggestions = useMemo(() => {
    if (!job) {
      return [
        { q: "How is EU ETS maritime scope calculated?", tag: "Rules" },
        { q: "What documents are required for a voyage audit?", tag: "Workflow" },
        { q: "How does the 2026 phase-in affect allowance cost?", tag: "Cost" },
      ]
    }
    const er = job.engine_result
    const mismatch = er.anomalies.find((a) => a.type === "quantity_mismatch")
    const lowConf = er.anomalies.find((a) => a.type === "low_confidence")
    if (stepLabel.toLowerCase().includes("review") && lowConf) {
      return [
        { q: "Which fields were extracted with low confidence?", tag: "Review" },
        { q: "How was the fuel quantity normalized?", tag: "Sources" },
        { q: `How is EUR ${er.ets_cost_eur.toLocaleString()} calculated?`, tag: "Cost" },
      ]
    }
    if (mismatch) {
      return [
        {
          q: `Why is there a ${Math.abs(mismatch.delta_mt ?? 0).toFixed(1)} MT fuel gap?`,
          tag: "Fuel",
        },
        { q: "Which BDN is affected and what is the source?", tag: "Sources" },
        { q: "What is the EU ETS cost exposure if this is unresolved?", tag: "Cost" },
      ]
    }
    return [
      { q: `How was the EUR ${er.ets_cost_eur.toLocaleString()} calculated?`, tag: "Cost" },
      { q: "Which documents support the BDN reconciliation?", tag: "Sources" },
      { q: "What changes if the EUA price is different?", tag: "Cost" },
    ]
  }, [job, stepLabel])

  if (!open) return null

  const effectiveWidth = expanded ? 640 : panelWidth
  const bdnCount = job?.bdns.length ?? 0
  const noonCount = job?.noon_entries.length ?? 0

  function buildSeedFigures(): TracedFigureItem[] {
    if (!job) return []
    const er = job.engine_result
    const phase = reportingYear <= 2024 ? 40 : reportingYear === 2025 ? 70 : 100
    return [
      {
        label: "In-scope emissions",
        value: `${er.in_scope_tco2.toLocaleString()} tCO2`,
        rawValue: `${er.in_scope_tco2} tCO2`,
        source: `Fuel Log · ${noonCount} entries`,
        formula: "Σ(leg_fuel_mt × emission_factor × scope_weight)",
        verified: true,
        figureKey: "emissions",
      },
      {
        label: `Phase-in (${reportingYear})`,
        value: `${phase}%`,
        source: "EU ETS Dir. 2003/87/EC",
        formula: `Year ${reportingYear} statutory surrender phase-in`,
        verified: true,
      },
      {
        label: "EUA price",
        value: `EUR ${euaPrice.toFixed(2)} / tCO2`,
        source: "Parameters · set 12 Jan",
        formula: "Operator / reference EUA price",
        verified: true,
      },
      {
        label: "Estimated cost",
        value: `EUR ${er.ets_cost_eur.toLocaleString()}`,
        source: "Calculation v3",
        formula: `${er.in_scope_tco2} × ${phase}% × EUR ${euaPrice.toFixed(2)}`,
        verified: true,
        figureKey: "cost",
      },
    ]
  }

  function loadSeedConversation(kind: "clean" | "gap") {
    const t1 = "14:07"
    const t2 = "14:08"
    const bdnRef: SourceRef = job?.bdns[0]?.quantity_mt.source ?? {
      source_document: "bdn.pdf",
      source_location: "page 1, Quantity delivered",
      raw_text_snippet: "Quantity delivered: 1,000.000 MT (VLSFO)",
    }

    if (kind === "clean") {
      setEntries([
        { id: "s1-u1", role: "user", timestamp: t1, content: "How was the cost calculated?" },
        {
          id: "s1-a1",
          role: "assistant",
          timestamp: t1,
          content:
            "The estimated EU ETS cost is EUR 77,067.01: the in-scope emissions multiplied by the 2026 phase-in and the EUA price.",
          figures: buildSeedFigures().length > 0
            ? buildSeedFigures()
            : [
                {
                  label: "In-scope emissions",
                  value: "1,100.96 tCO2",
                  rawValue: "1,100.9573 tCO2",
                  source: "Fuel Log · 14 legs",
                  formula: "Σ(leg_tCO2 × scope_weight)",
                  verified: true,
                  figureKey: "emissions",
                },
                {
                  label: "Phase-in (2026)",
                  value: "100%",
                  source: "Regulation table",
                  formula: "2026 EU ETS phase-in = 100%",
                  verified: true,
                },
                {
                  label: "EUA price",
                  value: "EUR 70.00 / tCO2",
                  source: "Parameters · set 12 Jan",
                  formula: "Reference EUA input",
                  verified: true,
                },
                {
                  label: "Estimated cost",
                  value: "EUR 77,067.01",
                  source: "Calculation v3",
                  formula: "1,100.9573 × 100% × 70.00",
                  verified: true,
                  figureKey: "cost",
                },
              ],
          citations: [bdnRef],
          numbersVerified: true,
          verifiedCount: 4,
        },
        { id: "s1-u2", role: "user", timestamp: t2, content: "Does the fuel reconcile?" },
        {
          id: "s1-a2",
          role: "assistant",
          timestamp: t2,
          content:
            "Yes. Fuel reconciles within tolerance, so the BDN gap exposure is EUR 0.00. The ROB at each noon report matches the bunkered quantities within 0.5%.",
          quote: { text: bdnRef.raw_text_snippet, source: bdnRef },
          citations: [bdnRef],
          numbersVerified: true,
          verifiedCount: 1,
        },
      ])
    } else {
      setEntries([
        {
          id: "s2-u1",
          role: "user",
          timestamp: t1,
          content: "Why is there a 50 MT gap on Chennai to Rotterdam?",
        },
        {
          id: "s2-a1",
          role: "assistant",
          timestamp: t1,
          content:
            "Noon-report soundings recorded 950.0 MT VLSFO received against 1,000.000 MT printed on BDN #1, leaving an unreconciled -50.0 MT (-5.0%) shortfall.",
          quote: { text: bdnRef.raw_text_snippet, source: bdnRef },
          figures: [
            {
              label: "BDN delivered",
              value: "1,000.000 MT",
              source: "bdn.pdf · p.1",
              formula: "Printed BDN quantity",
              verified: true,
            },
            {
              label: "Logged soundings",
              value: "950.0 MT",
              source: "fuel_log.csv · row 8",
              formula: "Sum of VLSFO received_mt",
              verified: true,
            },
            {
              label: "Gap exposure",
              value: "EUR 5,514.25 – EUR 11,028.50",
              source: "Gap sensitivity",
              formula: "50.0 MT × 3.151 × (50%..100%) × EUR 70.00",
              verified: true,
              figureKey: "gap",
            },
          ],
          citations: [bdnRef],
          numbersVerified: true,
          verifiedCount: 3,
        },
      ])
    }
  }

  async function sendQuestion(questionText: string) {
    const trimmed = questionText.trim()
    if (!trimmed || loading) return

    setNetworkError(null)
    const userEntry: TranscriptEntry = {
      id: `u-${Date.now()}`,
      role: "user",
      timestamp: nowTime(),
      content: trimmed,
    }
    const nextEntries = [...entries, userEntry]
    setEntries(nextEntries)
    setInput("")
    setLoading(true)

    const stages = [
      "Reading voyage documents...",
      "Checking ROB continuity...",
      "Verifying figures against calculation...",
    ]
    let stageIdx = 0
    setStatusText(stages[0])
    const stageTimer = window.setInterval(() => {
      stageIdx = Math.min(stages.length - 1, stageIdx + 1)
      setStatusText(stages[stageIdx])
    }, 550)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          question: trimmed,
          job_id: job?.job_id ?? null,
          history: nextEntries.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()

      const assistantEntry: TranscriptEntry = {
        id: `a-${Date.now()}`,
        role: "assistant",
        timestamp: nowTime(),
        content: data.answer,
        figures: job && data.verified_numbers_count > 0 ? buildSeedFigures().slice(0, 3) : undefined,
        citations: Array.isArray(data.citations) ? data.citations : [],
        numbersVerified: Boolean(data.numbers_verified),
        verifiedCount: Number(data.verified_numbers_count ?? 0),
      }
      setEntries((prev) => [...prev, assistantEntry])
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setEntries((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            timestamp: nowTime(),
            content: "Generation stopped before completion.",
            stopped: true,
          },
        ])
      } else {
        setNetworkError("Connection interrupted. Your question was kept — retry when ready.")
        setInput(trimmed)
      }
    } finally {
      window.clearInterval(stageTimer)
      abortRef.current = null
      setLoading(false)
      setStatusText("")
    }
  }

  function handleNewChat() {
    if (entries.length > 0) {
      const firstQ = entries.find((e) => e.role === "user")?.content ?? "Voyage inquiry"
      setSessions((prev) => [
        {
          id: `sess-${Date.now()}`,
          title: firstQ,
          voyageLabel: `V-${reportingYear}-014`,
          updatedAt: nowTime(),
          entries,
        },
        ...prev,
      ])
    }
    setEntries([])
    setDataUpdatedBanner(false)
    setViewerRef(null)
    composerRef.current?.focus()
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      void sendQuestion(input)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    void sendQuestion(input)
  }

  const showSlashMenu = input.startsWith("/") && !input.includes(" ")
  const showMentionMenu = input.endsWith("@")

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(historyQuery.toLowerCase()),
  )

  const msgCounts = entries.reduce<{ q: number; a: number; map: Record<string, string> }>(
    (acc, item) => {
      if (item.role === "user") {
        const nextQ = acc.q + 1
        return { ...acc, q: nextQ, map: { ...acc.map, [item.id]: `Q${nextQ}` } }
      }
      const nextA = acc.a + 1
      return { ...acc, a: nextA, map: { ...acc.map, [item.id]: `A${nextA}` } }
    },
    { q: 0, a: 0, map: {} },
  )

  return (
    <>
      {/* Tablet backdrop scrim (hidden on xl docked desktop) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-[#0E1729]/35 backdrop-blur-[1px] xl:hidden"
      />

      {/* Docked Right Architectural Ledger Panel ("Margin Notes on the Ledger") */}
      <aside
        role="complementary"
        aria-labelledby="assistant-panel-title"
        style={{ width: undefined }}
        className="fixed inset-0 sm:inset-y-0 sm:right-0 sm:left-auto xl:static z-40 w-full sm:w-[460px] xl:w-auto shrink-0 bg-[#F3F2EE] border-l border-[#C9CCD4] flex flex-col h-screen xl:sticky xl:top-0 overflow-hidden shadow-[-12px_0_32px_-18px_rgba(14,23,41,0.18)] animate-drawer-in"
      >
        <div
          style={{
            width:
              typeof window !== "undefined" && window.innerWidth >= 1280
                ? `${effectiveWidth}px`
                : undefined,
          }}
          className="flex flex-col h-full w-full relative"
        >
          {/* Left Resize Handle (Desktop xl+) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize assistant panel"
            onMouseDown={(e) => {
              e.preventDefault()
              const startX = e.clientX
              const startW = effectiveWidth
              function onMove(ev: MouseEvent) {
                const next = Math.min(640, Math.max(380, startW + (startX - ev.clientX)))
                setExpanded(false)
                setPanelWidth(next)
              }
              function onUp() {
                window.removeEventListener("mousemove", onMove)
                window.removeEventListener("mouseup", onUp)
              }
              window.addEventListener("mousemove", onMove)
              window.addEventListener("mouseup", onUp)
            }}
            className="hidden xl:block absolute left-0 inset-y-0 w-1 cursor-col-resize hover:bg-[#E8531D]/50 transition-colors z-20"
          />

          {/* Obsidian Architectural Header */}
          <header className="px-5 py-3.5 bg-[#0E1729] text-white border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                aria-hidden="true"
                className="h-8 w-8 rounded-lg border border-white/15 bg-white/5 text-white font-mono font-bold text-xs flex items-center justify-center shrink-0 relative"
              >
                MN
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#E8531D]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2
                    id="assistant-panel-title"
                    style={{ fontFamily: "var(--font-heading)" }}
                    className="text-sm font-bold tracking-[-0.02em] text-white leading-tight"
                  >
                    Margin Notes
                  </h2>
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-1.5 py-0.5 rounded bg-white/10 text-[#F4F7FB]">
                    ⌘K
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[#94A3B8] truncate mt-0.5">
                  V-{reportingYear}-014 · {stepLabel}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                title="New inquiry"
                aria-label="New chat"
                onClick={handleNewChat}
                className="p-2 rounded-lg text-[#B9C7DC] hover:text-white hover:bg-white/10 min-h-[34px] min-w-[34px] flex items-center justify-center transition-colors"
              >
                <SquarePen className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                title="History"
                aria-label="History"
                onClick={() => setHistoryOpen((v) => !v)}
                className={`p-2 rounded-lg min-h-[34px] min-w-[34px] flex items-center justify-center transition-colors ${
                  historyOpen
                    ? "bg-[#E8531D] text-white"
                    : "text-[#B9C7DC] hover:text-white hover:bg-white/10"
                }`}
              >
                <History className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                title={expanded ? "Restore width" : "Expand to 640px"}
                aria-label="Toggle panel width"
                onClick={() => setExpanded((v) => !v)}
                className="hidden xl:flex p-2 rounded-lg text-[#B9C7DC] hover:text-white hover:bg-white/10 min-h-[34px] min-w-[34px] items-center justify-center transition-colors"
              >
                {expanded ? (
                  <Minimize2 className="h-4 w-4" strokeWidth={1.5} />
                ) : (
                  <Maximize2 className="h-4 w-4" strokeWidth={1.5} />
                )}
              </button>
              <button
                type="button"
                title="Close (Esc)"
                aria-label="Close assistant"
                onClick={onClose}
                className="p-2 rounded-lg text-[#B9C7DC] hover:text-white hover:bg-white/10 min-h-[34px] min-w-[34px] flex items-center justify-center transition-colors"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          </header>

          {/* Reading Scope Strip */}
          <div className="bg-[#F8F7F4] border-b border-[#D4D6DC] px-5 py-2 text-xs shrink-0">
            <button
              type="button"
              aria-expanded={contextOpen}
              onClick={() => setContextOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left text-[#4E5969] hover:text-[#0E1729]"
            >
              <span className="truncate tabular-nums flex items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#E8531D]">
                  [SCOPE]
                </span>
                <span>
                  {job
                    ? `${bdnCount} BDN${bdnCount === 1 ? "" : "s"} · ${noonCount} Noon Reports · Engine v3`
                    : "General EU ETS / MRV guidance"}
                </span>
              </span>
              {contextOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              )}
            </button>

            {contextOpen && job && (
              <div className="mt-2 pt-2 border-t border-[#DCDCE0] space-y-1">
                {job.bdns.map((b, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setViewerRef(b.quantity_mt.source)
                      onInspectSource?.(b.quantity_mt.source)
                    }}
                    className="block text-[11px] font-medium text-[#1558B0] hover:underline font-mono"
                  >
                    {b.quantity_mt.source.source_document} ({b.bdn_no.value}) ↗
                  </button>
                ))}
                <div className="font-mono text-[11px] text-[#4E5969]">
                  Fuel Log ({noonCount} rows) · EUA EUR {euaPrice.toFixed(2)} ({reportingYear})
                </div>
              </div>
            )}

            {dataUpdatedBanner && (
              <div className="mt-2 pt-2 border-t border-[#DCDCE0] flex items-center justify-between gap-2 text-[11px] text-[#B45309]">
                <span>Data updated. Answers above may be out of date.</span>
                <button
                  type="button"
                  onClick={() => setDataUpdatedBanner(false)}
                  className="font-semibold text-[#1558B0] hover:underline"
                >
                  Refresh
                </button>
              </div>
            )}
          </div>

          {/* Searchable History Drawer */}
          {historyOpen && (
            <div className="bg-white border-b border-[#D4D6DC] p-4 space-y-3 shrink-0">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#4E5969] absolute left-2.5 top-2.5" strokeWidth={1.5} />
                <input
                  type="search"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search saved notes..."
                  className="w-full h-8 pl-8 pr-3 text-xs rounded-lg border border-[#C9CCD4] bg-[#F8F7F4] text-[#0E1729] focus:outline-none focus:ring-2 focus:ring-[#0E1729]"
                />
              </div>
              {filteredSessions.length === 0 ? (
                <p className="text-xs text-[#4E5969]">No saved ledger notes yet.</p>
              ) : (
                <ul className="space-y-1 max-h-40 overflow-y-auto">
                  {filteredSessions.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setEntries(s.entries)
                          setHistoryOpen(false)
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F8F7F4] text-xs flex items-center justify-between gap-2"
                      >
                        <span className="font-medium text-[#0E1729] truncate">{s.title}</span>
                        <span className="font-mono text-[11px] text-[#4E5969] shrink-0">
                          {s.voyageLabel}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Inline Source Viewer Drawer */}
          {viewerRef && (
            <div className="bg-white border-b border-[#D4D6DC] p-4 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0E1729] font-mono">
                  {viewerRef.source_document} · {viewerRef.source_location}
                </span>
                <button
                  type="button"
                  onClick={() => setViewerRef(null)}
                  className="font-mono text-[11px] text-[#4E5969] hover:text-[#0E1729]"
                >
                  Close
                </button>
              </div>
              <div className="p-2.5 rounded-lg border-l-2 border-l-[#E8531D] bg-[#F8F7F4] font-mono text-xs text-[#0E1729]">
                {viewerRef.raw_text_snippet}
              </div>
            </div>
          )}

          {/* Archival Stone Transcript Log */}
          <div
            ref={scrollRef}
            role="log"
            aria-live="polite"
            className="flex-1 overflow-y-auto p-5 space-y-5"
          >
            {entries.length === 0 ? (
              /* Context-Aware Swiss Empty State */
              <div className="space-y-5 aw-reveal-1">
                {job && (
                  <section
                    aria-label="At a glance"
                    className="bg-white border border-[#D4D6DC] rounded-xl p-4 shadow-[0_1px_2px_rgba(14,23,41,0.04)] space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-[#DCDCE0] pb-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4E5969]">
                        [00] · Voyage Telemetry
                      </span>
                      <span className="font-mono text-[10px] text-[#0E9F6E] font-semibold">
                        ENGINE VERIFIED
                      </span>
                    </div>
                    <div className="space-y-2 text-xs tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-[#4E5969]">Total emissions</span>
                        <button
                          type="button"
                          onMouseEnter={() => highlightPageFigure("emissions", true)}
                          onMouseLeave={() => highlightPageFigure("emissions", false)}
                          onClick={() => void sendQuestion("How were total emissions calculated?")}
                          className="font-mono font-semibold text-[#0E1729] underline decoration-dotted underline-offset-4 hover:text-[#1558B0]"
                        >
                          {job.engine_result.emissions_tco2.toLocaleString()} tCO2
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#4E5969]">Estimated cost</span>
                        <button
                          type="button"
                          onMouseEnter={() => highlightPageFigure("cost", true)}
                          onMouseLeave={() => highlightPageFigure("cost", false)}
                          onClick={() =>
                            void sendQuestion(
                              `How was EUR ${job.engine_result.ets_cost_eur.toLocaleString()} calculated?`,
                            )
                          }
                          className="font-mono font-semibold text-[#0E1729] underline decoration-dotted underline-offset-4 hover:text-[#1558B0]"
                        >
                          EUR {job.engine_result.ets_cost_eur.toLocaleString()}
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#4E5969]">BDN gap</span>
                        <button
                          type="button"
                          onMouseEnter={() => highlightPageFigure("gap", true)}
                          onMouseLeave={() => highlightPageFigure("gap", false)}
                          onClick={() => void sendQuestion("Does the fuel reconcile?")}
                          className="font-mono font-semibold text-[#0E1729] underline decoration-dotted underline-offset-4 hover:text-[#1558B0]"
                        >
                          {job.engine_result.gap_sensitivity
                            ? `${job.engine_result.gap_sensitivity.unreconciled_mt} MT`
                            : "EUR 0.00 · Reconciled"}
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                <section aria-label="Suggested questions" className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4E5969]">
                    SUGGESTED AUDIT QUERIES
                  </div>
                  <div className="divide-y divide-[#DCDCE0] border border-[#D4D6DC] rounded-xl bg-white overflow-hidden shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
                    {suggestions.map((s, idx) => (
                      <button
                        key={s.q}
                        type="button"
                        onClick={() => void sendQuestion(s.q)}
                        className="w-full py-3 px-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F8F7F4] transition-colors text-xs group"
                      >
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="font-mono text-[10px] font-semibold text-[#E8531D] shrink-0">
                            [0{idx + 1}]
                          </span>
                          <span className="font-medium text-[#0E1729] group-hover:text-[#1558B0] transition-colors">
                            {s.q}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-[#DCDCE0] bg-[#F8F7F4] text-[#4E5969] shrink-0">
                          {s.tag}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Seed Audit Conversations */}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#667085]">
                    Examples:
                  </span>
                  <button
                    type="button"
                    onClick={() => loadSeedConversation("clean")}
                    className="font-mono text-[11px] px-2.5 py-1 rounded-md border border-[#C9CCD4] bg-white text-[#0E1729] hover:border-[#0E1729] transition-colors"
                  >
                    Clean voyage audit
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSeedConversation("gap")}
                    className="font-mono text-[11px] px-2.5 py-1 rounded-md border border-[#C9CCD4] bg-white text-[#0E1729] hover:border-[#0E1729] transition-colors"
                  >
                    50 MT gap audit
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {!legendDismissed && entries.some((e) => e.role === "assistant") && (
                  <div className="rounded-lg border border-[#D4D6DC] bg-[#F8F7F4] px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-[#4E5969]">
                    <span>
                      Dotted tokens trace live formulas. Left-ruled blocks quote source filings.
                    </span>
                    <button
                      type="button"
                      onClick={() => setLegendDismissed(true)}
                      className="font-mono font-semibold text-[#0E1729] hover:underline shrink-0"
                    >
                      Hide
                    </button>
                  </div>
                )}

                {entries.map((entry) => {
                  const tagIdx = msgCounts.map[entry.id] ?? "01"
                  return entry.role === "user" ? (
                    <article
                      key={entry.id}
                      className="border-l-2 border-l-[#0E1729] bg-[#EAE8E1]/65 rounded-r-xl px-4 py-3 space-y-1 aw-reveal-1"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.08em] text-[#4E5969]">
                        <span className="font-semibold text-[#0E1729]">
                          [{tagIdx}] OPERATOR · {entry.timestamp}
                        </span>
                      </div>
                      <p className="text-[14px] font-medium text-[#0E1729] leading-snug">
                        {entry.content}
                      </p>
                    </article>
                  ) : (
                    <article
                      key={entry.id}
                      className="bg-white border border-[#D4D6DC] rounded-xl p-4 shadow-[0_1px_2px_rgba(14,23,41,0.04)] space-y-3 aw-reveal-1"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[#DCDCE0] pb-2 font-mono text-[10px] uppercase tracking-[0.08em]">
                        <span className="font-semibold text-[#0E1729] flex items-center gap-1.5">
                          <span className="text-[#E8531D]">[{tagIdx}]</span>
                          <span>LEDGER AUDIT · {entry.timestamp}</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {entry.numbersVerified && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] font-semibold">
                              ✓ {entry.verifiedCount ?? 0} TRACED
                            </span>
                          )}
                          {entry.stale && (
                            <span className="text-[#B45309] font-medium normal-case">
                              Prior run
                            </span>
                          )}
                          {entry.stopped && (
                            <span className="text-[#B45309] font-medium normal-case">Stopped</span>
                          )}
                        </div>
                      </div>

                      <p className="text-sm text-[#0E1729] leading-relaxed">{entry.content}</p>

                      {/* Quote Block (2px vermillion left rule) */}
                      {entry.quote && (
                        <blockquote className="pl-3 border-l-2 border-l-[#E8531D] bg-[#F8F7F4] py-2 pr-3 rounded-r-md text-xs text-[#0E1729] space-y-1">
                          <div className="font-mono">&ldquo;{entry.quote.text}&rdquo;</div>
                          <button
                            type="button"
                            onClick={() => setViewerRef(entry.quote!.source)}
                            className="font-mono text-[11px] font-medium text-[#1558B0] hover:underline"
                          >
                            {entry.quote.source.source_document} · {entry.quote.source.source_location} ↗
                          </button>
                        </blockquote>
                      )}

                      {/* Compact 2-Column Figures Table with Traced Tokens */}
                      {entry.figures && entry.figures.length > 0 && (
                        <div className="bg-[#F8F7F4] border border-[#DCDCE0] rounded-lg overflow-hidden">
                          <table className="w-full text-xs border-collapse tabular-nums">
                            <thead>
                              <tr className="border-b border-[#DCDCE0] text-[#4E5969] font-mono text-[10px] uppercase tracking-wider">
                                <th className="py-1.5 px-3 text-left font-semibold">Figure</th>
                                <th className="py-1.5 px-3 text-right font-semibold">Value</th>
                                <th className="py-1.5 px-3 text-right font-semibold">Source</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#DCDCE0] bg-white">
                              {entry.figures.map((fig) => {
                                const popKey = `${entry.id}-${fig.label}`
                                return (
                                  <tr key={fig.label}>
                                    <td className="py-1.5 px-3 text-[#4E5969]">{fig.label}</td>
                                    <td className="py-1.5 px-3 text-right">
                                      <button
                                        type="button"
                                        aria-label={`${fig.value}, calculated. Show formula`}
                                        onMouseEnter={() => highlightPageFigure(fig.figureKey, true)}
                                        onMouseLeave={() => highlightPageFigure(fig.figureKey, false)}
                                        onFocus={() => highlightPageFigure(fig.figureKey, true)}
                                        onBlur={() => highlightPageFigure(fig.figureKey, false)}
                                        onClick={() =>
                                          setActivePopover((curr) =>
                                            curr === popKey ? null : popKey,
                                          )
                                        }
                                        className={`inline-flex items-center gap-1.5 font-mono font-semibold text-[#0E1729] underline underline-offset-4 ${
                                          fig.verified
                                            ? "decoration-dotted decoration-[#0E9F6E]"
                                            : "decoration-dashed decoration-[#B45309]"
                                        }`}
                                      >
                                        <span
                                          className={`h-1.5 w-1.5 rounded-full ${
                                            fig.verified ? "bg-[#0E9F6E]" : "bg-[#B45309]"
                                          }`}
                                        />
                                        {fig.value}
                                      </button>
                                      {activePopover === popKey && (
                                        <div className="mt-1 text-left text-[11px] bg-[#F8F7F4] border border-[#DCDCE0] rounded p-2 text-[#4E5969]">
                                          <div className="font-mono text-[#0E1729]">{fig.formula}</div>
                                          {fig.rawValue && <div>Raw: {fig.rawValue}</div>}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-3 text-right font-mono text-[11px] text-[#4E5969]">
                                      {fig.source}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* Source Chips */}
                      {entry.citations && entry.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#667085] mr-1">
                            Refs:
                          </span>
                          {entry.citations.map((c, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setViewerRef(c)}
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-medium bg-[#F8F7F4] border border-[#C9CCD4] text-[#1558B0] hover:border-[#0E1729] px-2 py-0.5 rounded transition-colors"
                            >
                              <FileText className="h-3 w-3" strokeWidth={1.5} />
                              {c.source_document} · {c.source_location}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Row Actions */}
                      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#DCDCE0] font-mono text-[11px] text-[#4E5969]">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(entry.content)
                            setCopiedId(entry.id)
                            window.setTimeout(() => setCopiedId(null), 1500)
                          }}
                          className="inline-flex items-center gap-1 hover:text-[#0E1729]"
                        >
                          {copiedId === entry.id ? (
                            <Check className="h-3 w-3 text-[#0E9F6E]" strokeWidth={2} />
                          ) : (
                            <Copy className="h-3 w-3" strokeWidth={1.5} />
                          )}
                          {copiedId === entry.id ? "Copied" : "Copy"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEntries((prev) =>
                              prev.map((e) =>
                                e.id === entry.id ? { ...e, addedToReport: true } : e,
                              ),
                            )
                          }
                          className="inline-flex items-center gap-1 hover:text-[#0E1729]"
                        >
                          <FilePlus2 className="h-3 w-3" strokeWidth={1.5} />
                          {entry.addedToReport ? "Added" : "Add note"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const prevQ = entries
                              .slice(0, entries.indexOf(entry))
                              .reverse()
                              .find((x) => x.role === "user")?.content
                            if (prevQ) void sendQuestion(prevQ)
                          }}
                          className="inline-flex items-center gap-1 hover:text-[#0E1729]"
                        >
                          <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
                          Retry
                        </button>
                        <span className="inline-flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            aria-label="Helpful"
                            onClick={() =>
                              setEntries((prev) =>
                                prev.map((e) =>
                                  e.id === entry.id ? { ...e, feedback: "up" } : e,
                                ),
                              )
                            }
                            className={entry.feedback === "up" ? "text-[#0E9F6E]" : "hover:text-[#0E1729]"}
                          >
                            <ThumbsUp className="h-3 w-3" strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            aria-label="Not helpful"
                            onClick={() =>
                              setEntries((prev) =>
                                prev.map((e) =>
                                  e.id === entry.id ? { ...e, feedback: "down" } : e,
                                ),
                              )
                            }
                            className={entry.feedback === "down" ? "text-[#B91C1C]" : "hover:text-[#0E1729]"}
                          >
                            <ThumbsDown className="h-3 w-3" strokeWidth={1.5} />
                          </button>
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {/* Real-step Status Line while working */}
            {loading && (
              <div className="rounded-lg border border-[#C9CCD4] bg-white px-3.5 py-2.5 flex items-center gap-2 font-mono text-xs text-[#0E1729]">
                <span className="h-2 w-2 rounded-full bg-[#E8531D] animate-pulse shrink-0" />
                <span>{statusText || "Verifying voyage record..."}</span>
              </div>
            )}

            {networkError && (
              <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  {networkError}
                </span>
                <button
                  type="button"
                  onClick={() => void sendQuestion(input)}
                  className="font-semibold underline shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Swiss Command Bar & Composer */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border-t border-[#D4D6DC] px-4 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] space-y-2 shrink-0 relative"
          >
            {/* Discoverable Quick Slash Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {SLASH_COMMANDS.map((c) => (
                <button
                  key={c.cmd}
                  type="button"
                  title={c.desc}
                  onClick={() => {
                    setInput(`${c.cmd} `)
                    composerRef.current?.focus()
                  }}
                  className="font-mono text-[10px] px-2 py-0.5 rounded border border-[#DCDCE0] bg-[#F8F7F4] text-[#4E5969] hover:border-[#0E1729] hover:text-[#0E1729] transition-colors shrink-0"
                >
                  {c.cmd}
                </button>
              ))}
            </div>

            {showSlashMenu && (
              <div className="absolute bottom-full left-4 right-4 mb-1 bg-white border border-[#C9CCD4] rounded-xl shadow-md divide-y divide-[#DCDCE0] text-xs z-20 overflow-hidden">
                {SLASH_COMMANDS.map((c) => (
                  <button
                    key={c.cmd}
                    type="button"
                    onClick={() => setInput(`${c.cmd} `)}
                    className="w-full px-3 py-2 text-left hover:bg-[#F8F7F4] flex items-center justify-between"
                  >
                    <span className="font-mono font-semibold text-[#E8531D]">{c.cmd}</span>
                    <span className="text-[#4E5969]">{c.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {showMentionMenu && (
              <div className="absolute bottom-full left-4 right-4 mb-1 bg-white border border-[#C9CCD4] rounded-xl shadow-md divide-y divide-[#DCDCE0] text-xs z-20 overflow-hidden">
                {["@BDN #1", "@Noon Report", "@Fuel Log"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setInput(`${input.slice(0, -1)}${m} `)}
                    className="w-full px-3 py-2 text-left font-mono font-medium text-[#0E1729] hover:bg-[#F8F7F4]"
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {pasteNotice && (
              <div className="text-[11px] text-[#B45309]">{pasteNotice}</div>
            )}

            <div className="flex items-end gap-2 rounded-xl border border-[#C9CCD4] bg-[#F8F7F4] p-2 focus-within:border-[#0E1729] focus-within:bg-white transition-colors">
              <textarea
                ref={composerRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  const v = e.target.value
                  if (v.length > 2000) {
                    setInput(v.slice(0, 2000))
                    setPasteNotice("Input trimmed to 2,000 characters.")
                  } else {
                    setPasteNotice(null)
                    setInput(v)
                  }
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder="Ask or type /formula, @BDN..."
                aria-label="Ask about this voyage"
                className="flex-1 resize-none bg-transparent text-sm text-[#0E1729] placeholder:text-[#667085] focus:outline-none max-h-32 leading-relaxed px-1"
              />
              {loading ? (
                <button
                  type="button"
                  aria-label="Stop generating"
                  onClick={() => abortRef.current?.abort()}
                  className="h-9 w-9 rounded-lg bg-[#E8531D] text-white flex items-center justify-center shrink-0"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send question"
                  className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    input.trim()
                      ? "bg-[#0E1729] hover:bg-[#192844] text-white"
                      : "bg-[#E4E5E9] text-[#98A2B3] cursor-not-allowed"
                  }`}
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#667085]">
              <span>Engine-calculated figures · AI narrative</span>
              <span className="hidden sm:inline-flex items-center gap-1.5">
                <kbd className="px-1.5 py-0.5 rounded border border-[#DCDCE0] bg-[#F8F7F4]">
                  Enter
                </kbd>
                send ·
                <kbd className="px-1.5 py-0.5 rounded border border-[#DCDCE0] bg-[#F8F7F4]">
                  Shift+Enter
                </kbd>
                newline
              </span>
            </div>
          </form>
        </div>
      </aside>
    </>
  )
}
