import { useEffect, useRef, useState } from "react"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Home,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Settings,
  ShieldCheck,
  Ship,
  Table2,
} from "lucide-react"
import { ChatPanel } from "@/components/ChatPanel"
import { CostChart } from "@/components/CostChart"
import { KpiCards } from "@/components/KpiCards"
import { LivingChart, type LivingChartProps } from "@/components/LivingChart"
import {
  LoadWorkspace,
  type RecentVoyageRow,
  type SlotKey,
  type StagedDoc,
} from "@/components/LoadWorkspace"
import { LoginPage } from "@/components/LoginPage"
import { ReviewTable } from "@/components/ReviewTable"
import { SampleVoyageModal } from "@/components/SampleVoyageModal"
import { VerificationSeal } from "@/components/VerificationSeal"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { ComplianceJobResponse, SourceRef } from "@/types/compliance"

type Step = "load" | "reading" | "review" | "findings" | "trust" | "report"

const STEP_ORDER: { id: Step; label: string; icon: typeof Home }[] = [
  { id: "load", label: "Load", icon: Home },
  { id: "reading", label: "Extraction", icon: FileText },
  { id: "review", label: "Review", icon: Table2 },
  { id: "findings", label: "Findings & Cost", icon: BarChart3 },
  { id: "trust", label: "Trust Panel", icon: ShieldCheck },
  { id: "report", label: "Report", icon: FileSpreadsheet },
]

const READING_STAGES = [
  "Reading BDN PDF & flow-meter seals...",
  "Reading noon report & daily fuel log...",
  "Normalizing units & mapping columns...",
  "Running deterministic reconciliation, ROB & EU ETS checks...",
]

const INITIAL_RECENT_VOYAGES: RecentVoyageRow[] = [
  {
    id: "v-2026-014",
    voyage: "Chennai → Rotterdam (V-2026-014)",
    vessel: "MV Chennai Star",
    period: "01 Mar – 19 Mar 2026",
    status: "Needs review",
    updatedAt: "2026-03-19 14:30",
    sampleSetId: "set_b_mismatch",
  },
  {
    id: "v-2026-011",
    voyage: "Chennai → Rotterdam (V-2026-011)",
    vessel: "MV Chennai Star",
    period: "04 Feb – 22 Feb 2026",
    status: "Clean",
    updatedAt: "2026-02-23 09:15",
    sampleSetId: "set_a_clean",
  },
  {
    id: "v-2026-009",
    voyage: "Singapore → Rotterdam (V-2026-009)",
    vessel: "MV Pacific Trader",
    period: "12 Jan – 29 Jan 2026",
    status: "Needs review",
    updatedAt: "2026-01-30 16:45",
    sampleSetId: "set_c_messy",
  },
]

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const ALLOWED_EXTS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".csv"])

export function App() {
  const [step, setStep] = useState<Step>("load")
  const [euaPrice, setEuaPrice] = useState<number>(70.0)
  const [reportingYear, setReportingYear] = useState<number>(2026)
  const [readingIdx, setReadingIdx] = useState<number>(0)
  const [job, setJob] = useState<ComplianceJobResponse | null>(null)
  const [activeSource, setActiveSource] = useState<SourceRef | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isRecalculating, setIsRecalculating] = useState<boolean>(false)
  const [stagedDocs, setStagedDocs] = useState<StagedDoc[]>([])
  const [useCustomPrice, setUseCustomPrice] = useState<boolean>(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false)
  const [sampleModalOpen, setSampleModalOpen] = useState<boolean>(false)
  const [helpOpen, setHelpOpen] = useState<boolean>(false)
  const [recentVoyages, setRecentVoyages] = useState<RecentVoyageRow[]>(INITIAL_RECENT_VOYAGES)
  const [chatOpen, setChatOpen] = useState<boolean>(false)
  const [isStepExiting, setIsStepExiting] = useState<boolean>(false)
  const stepTransitionTimer = useRef<number | null>(null)

  function navigateStep(nextStep: Step) {
    if (nextStep === step) return
    if (stepTransitionTimer.current) {
      window.clearTimeout(stepTransitionTimer.current)
      stepTransitionTimer.current = null
    }
    setIsStepExiting(false)
    setStep(nextStep)
    window.scrollTo({ top: 0 })
  }
  const [operator, setOperator] = useState<{ name: string; email: string } | null>(() => {
    const saved = sessionStorage.getItem("aplustre_operator")
    if (!saved) return null
    try {
      return JSON.parse(saved) as { name: string; email: string }
    } catch {
      return null
    }
  })
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((u) => {
        if (u?.authenticated) {
          setOperator({ name: u.name, email: u.email })
        }
      })
      .catch(() => {})
  }, [])

  // Global Cmd/Ctrl+K to toggle Assistant panel, Esc to close
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setChatOpen((v) => !v)
      } else if (e.key === "Escape" && chatOpen) {
        setChatOpen(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [chatOpen])

  async function runWithProgress(fetcher: () => Promise<Response>) {
    setError(null)
    setStep("reading")
    setReadingIdx(0)

    const timer = window.setInterval(() => {
      setReadingIdx((prev) => (prev < READING_STAGES.length - 1 ? prev + 1 : prev))
    }, 350)

    try {
      const res = await fetcher()
      if (!res.ok) {
        const msg = await res.text()
        throw new Error(msg || `HTTP ${res.status}`)
      }
      const data: ComplianceJobResponse = await res.json()
      setJob(data)
      if (data.bdns[0]?.quantity_mt.source) {
        setActiveSource(data.bdns[0].quantity_mt.source)
      }
      window.setTimeout(() => {
        window.clearInterval(timer)
        navigateStep("review")
      }, 650)
    } catch (err) {
      window.clearInterval(timer)
      setError(err instanceof Error ? err.message : "Failed to analyze documents")
      navigateStep("load")
    }
  }

  function loadSample(setName: string) {
    setSampleModalOpen(false)
    void runWithProgress(() =>
      fetch(
        `/api/analyze/sample/${setName}?demo_cache=true&year=${reportingYear}&eua_price_eur=${euaPrice}`,
        { method: "POST" },
      ),
    )
  }

  function inferSlot(filename: string): SlotKey {
    const lower = filename.toLowerCase()
    if (lower.endsWith(".csv")) return "csv"
    if (lower.includes("noon")) return "noon"
    return "bdn"
  }

  function validateFile(file: File): string | undefined {
    const ext = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`
    if (!ALLOWED_EXTS.has(ext)) {
      return `Unsupported file type (${ext}). Upload PDF, PNG, JPG, or CSV.`
    }
    if (file.size === 0) {
      return "This file is empty (0 bytes). Export a valid file and re-upload."
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return "File exceeds the 10 MB limit. Compress or split the document and re-upload."
    }
    return undefined
  }

  function addDocs(fileList: FileList | null, targetSlot?: SlotKey) {
    if (!fileList || fileList.length === 0) return
    const incoming: StagedDoc[] = Array.from(fileList).map((file, idx) => {
      const slot = targetSlot ?? inferSlot(file.name)
      const err = validateFile(file)
      return {
        id: `${file.name}-${Date.now()}-${idx}`,
        file,
        slot,
        autoSorted: !targetSlot,
        progress: err ? 0 : 35,
        error: err,
      }
    })

    setStagedDocs((prev) => {
      const next = [...prev]
      for (const item of incoming) {
        if (item.slot === "csv" && !item.error) {
          const existingIdx = next.findIndex((d) => d.slot === "csv")
          if (existingIdx >= 0) next.splice(existingIdx, 1)
        }
        next.push(item)
      }
      return next
    })

    // Smooth upload progress simulation to 100%
    window.setTimeout(() => {
      setStagedDocs((prev) =>
        prev.map((d) =>
          incoming.some((n) => n.id === d.id && !d.error)
            ? { ...d, progress: 100 }
            : d,
        ),
      )
    }, 180)
  }

  function analyzeStagedFiles() {
    const validFiles = stagedDocs.filter((d) => !d.error).map((d) => d.file)
    if (validFiles.length === 0) return
    const formData = new FormData()
    validFiles.forEach((f) => formData.append("files", f))
    formData.append("demo_cache", "false")
    formData.append("year", String(reportingYear))
    formData.append("eua_price_eur", String(euaPrice))
    void runWithProgress(() =>
      fetch("/api/analyze/upload", { method: "POST", body: formData }),
    )
  }

  function saveDraft() {
    const firstFile = stagedDocs.find((d) => !d.error)?.file.name ?? "Unsaved documents"
    const draftRow: RecentVoyageRow = {
      id: `draft-${Date.now()}`,
      voyage: `Draft · ${firstFile}`,
      vessel: "Pending extraction",
      period: `${reportingYear}`,
      status: "Draft",
      updatedAt: new Date().toISOString().slice(0, 16).replace("T", " "),
    }
    setRecentVoyages((prev) => [draftRow, ...prev.filter((r) => !r.id.startsWith("draft-"))])
  }

  async function handleUpdateQuantity(bdnIndex: number, newQty: number) {
    if (!job) return
    const updatedBdns = job.bdns.map((b, idx) =>
      idx === bdnIndex
        ? { ...b, quantity_mt: { ...b.quantity_mt, value: newQty } }
        : b,
    )
    setIsRecalculating(true)
    try {
      const res = await fetch("/api/recalculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bdns: updatedBdns,
          noon_entries: job.noon_entries,
          extraction_anomalies: job.extraction_anomalies,
          year: reportingYear,
          eua_price_eur: euaPrice,
          demo_cache: job.demo_cache_used,
        }),
      })
      if (res.ok) {
        const updated: ComplianceJobResponse = await res.json()
        setJob(updated)
      }
    } finally {
      setIsRecalculating(false)
    }
  }

  if (!operator) {
    return (
      <LoginPage
        onLogin={(name, email) => {
          const op = { name, email }
          sessionStorage.setItem("aplustre_operator", JSON.stringify(op))
          setOperator(op)
        }}
      />
    )
  }

  const hasCritical = Boolean(job?.engine_result.anomalies.some((a) => a.severity === "critical"))
  const hasWarning = Boolean(job?.engine_result.anomalies.some((a) => a.severity === "warning"))

  const chartPreset: LivingChartProps = (() => {
    if (step === "load") {
      return {
        variant: "night",
        intensity: 1.0,
        speed: 1.0,
        progress: 0.82,
        dashed: true,
        verdict: "neutral",
      }
    }
    if (step === "reading") {
      return {
        variant: "night",
        intensity: 1.18,
        speed: 1.25,
        progress: 0.25 + (readingIdx / 3) * 0.7,
        dashed: false,
        verdict: "neutral",
      }
    }
    if (step === "review") {
      return {
        variant: "paper",
        intensity: 0.45,
        speed: 0.8,
        progress: 0.82,
        dashed: false,
        verdict: "neutral",
      }
    }
    if (step === "findings") {
      return {
        variant: "paper",
        intensity: 0.4,
        speed: hasCritical || hasWarning ? 0.85 : 0.6,
        progress: 1.0,
        dashed: false,
        verdict: hasCritical ? "alert" : hasWarning ? "warning" : "clean",
      }
    }
    return {
      variant: step === "report" ? "night" : "paper",
      intensity: 0.24,
      speed: 0.15,
      progress: 1.0,
      dashed: false,
      verdict: hasCritical ? "alert" : hasWarning ? "warning" : "clean",
    }
  })()

  const isNightScene = chartPreset.variant === "night"

  return (
    <div className="min-h-screen text-[var(--vl-ink)] flex flex-col md:flex-row font-sans relative">
      <LivingChart {...chartPreset} />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-[var(--vl-surface)] focus:text-[var(--vl-accent)] focus:px-3 focus:py-2 focus:rounded-lg focus:border focus:border-[var(--vl-accent)] text-xs font-semibold"
      >
        Skip to main content
      </a>

      {/* Collapsible AppShell Sidebar (232px expanded / 64px collapsed) */}
      <aside
        aria-label="Primary navigation"
        className={`hidden md:flex bg-[var(--vl-surface)] border-r border-[var(--vl-border)] flex-col justify-between py-4 shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? "w-16 px-2" : "w-[232px] px-3"
        }`}
      >
        <div className="space-y-5">
          <div className={`flex items-center ${sidebarCollapsed ? "justify-center" : "justify-between px-1"}`}>
            <button
              type="button"
              title="Aplustre Workspace"
              onClick={() => navigateStep("load")}
              className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded-lg p-1"
            >
              <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#E4E7EC] flex items-center justify-center shrink-0">
                <div className="grid grid-cols-2 gap-0.5 w-3.5 h-3.5">
                  <span className="bg-[#1558B0] rounded-[1px]" />
                  <span className="bg-[#0E9F6E] rounded-[1px]" />
                  <span className="bg-[#1558B0]/60 rounded-[1px]" />
                  <span className="bg-[#0B1F44] rounded-[1px]" />
                </div>
              </div>
              {!sidebarCollapsed && (
                <span className="text-base font-semibold tracking-[-0.02em] text-[var(--vl-ink)]">
                  Aplustre
                </span>
              )}
            </button>
            {!sidebarCollapsed && (
              <button
                type="button"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                onClick={() => setSidebarCollapsed(true)}
                className="p-1.5 rounded-lg text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)] hover:bg-[var(--vl-surface-muted)]"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <div className="flex justify-center">
              <button
                type="button"
                title="Expand sidebar"
                aria-label="Expand sidebar"
                onClick={() => setSidebarCollapsed(false)}
                className="p-1.5 rounded-lg text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)] hover:bg-[var(--vl-surface-muted)]"
              >
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          )}

          <nav aria-label="Workspace sections" className="space-y-1">
            {[
              { id: "workspace", label: "Workspace", icon: Home, active: step === "load", target: "load" as Step, enabled: true },
              { id: "voyages", label: "Voyages", icon: Ship, active: step === "review" || step === "findings", target: (job ? "findings" : "load") as Step, enabled: Boolean(job) },
              { id: "reports", label: "Reports", icon: FileSpreadsheet, active: step === "report", target: "report" as Step, enabled: Boolean(job) },
              { id: "audit", label: "Audit Trail", icon: ShieldCheck, active: step === "trust", target: "trust" as Step, enabled: Boolean(job) },
              { id: "settings", label: "Settings", icon: Settings, active: false, target: "load" as Step, enabled: true },
            ].map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  title={sidebarCollapsed ? item.label : item.enabled ? undefined : "Available after documents are analyzed"}
                  disabled={!item.enabled}
                  onClick={() => item.enabled && navigateStep(item.target)}
                  className={`relative w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] ${
                    sidebarCollapsed ? "justify-center" : ""
                  } ${
                    item.active
                      ? "bg-[#EFF6FF] text-[var(--vl-ink)] font-semibold"
                      : item.enabled
                        ? "text-[var(--vl-ink-secondary)] hover:bg-[var(--vl-surface-muted)] hover:text-[var(--vl-ink)] font-medium"
                        : "text-[#98A2B3] cursor-default font-medium"
                  }`}
                >
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[var(--vl-accent)]"
                    />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      item.active ? "text-[var(--vl-accent)]" : ""
                    }`}
                    strokeWidth={1.5}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[var(--vl-border)] pt-3">
          <button
            type="button"
            title="Help & Documentation"
            onClick={() => setHelpOpen((v) => !v)}
            className={`w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--vl-ink-secondary)] hover:bg-[var(--vl-surface-muted)] hover:text-[var(--vl-ink)] min-h-[40px] ${
              sidebarCollapsed ? "justify-center" : ""
            }`}
          >
            <HelpCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            {!sidebarCollapsed && <span>Help</span>}
          </button>

          <div
            className={`flex items-center ${
              sidebarCollapsed ? "justify-center" : "justify-between px-2"
            } py-1.5`}
          >
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--vl-ink)] truncate">
                  {operator.name}
                </div>
                <div className="text-[11px] text-[var(--vl-ink-secondary)] truncate">
                  {operator.email}
                </div>
              </div>
            )}
            <button
              type="button"
              title={`Sign out (${operator.name})`}
              aria-label="Sign out"
              onClick={() => {
                void fetch("/api/auth/logout", { method: "POST" })
                sessionStorage.removeItem("aplustre_operator")
                setOperator(null)
                setJob(null)
                setStep("load")
              }}
              className="w-8 h-8 rounded-lg border border-[var(--vl-border)] bg-[var(--vl-surface-muted)] text-[var(--vl-ink)] flex items-center justify-center hover:border-[var(--vl-accent)] hover:text-[var(--vl-accent)] transition-colors shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 relative overflow-x-hidden pb-16 md:pb-0">
        {/* Top Bar (56px, 1px bottom rule, solid opaque) */}
        <header className="h-14 bg-[var(--vl-surface)] border-b border-[var(--vl-border)] px-5 sm:px-8 sticky top-0 z-20 flex items-center">
          <div className="max-w-[1200px] w-full mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-base font-semibold tracking-[-0.02em] text-[var(--vl-ink)] md:hidden">
                Aplustre
              </span>
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--vl-ink-secondary)] truncate">
                EU ETS &amp; MRV Carbon Compliance
              </span>
              {job?.sample_set && (
                <Badge className="bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] hover:bg-[#FFFBEB] text-[11px] font-semibold rounded-full px-2.5 py-0.5">
                  Demo workspace
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setChatOpen(true)}
                className="rounded-lg border-[#C9CCD4] bg-[var(--vl-surface)] text-[var(--vl-ink)] hover:border-[var(--vl-ink)] text-xs font-semibold px-3 min-h-[34px] gap-2"
              >
                <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Margin Notes</span>
                <kbd className="hidden sm:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--vl-surface-muted)] border border-[var(--vl-border)] text-[var(--vl-ink-secondary)]">
                  ⌘K
                </kbd>
              </Button>
              <button
                type="button"
                onClick={() => setHelpOpen((v) => !v)}
                className="hidden sm:inline-flex items-center text-xs font-medium text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)] px-2 py-1.5"
              >
                Help
              </button>
              {step !== "load" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-lg border-[#C9CCD4] bg-[var(--vl-surface)] text-[var(--vl-ink)] hover:border-[var(--vl-ink)] text-xs font-medium px-3 min-h-[34px]"
                  onClick={() => {
                    setJob(null)
                    setStagedDocs([])
                    navigateStep("load")
                  }}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
                  New Audit
                </Button>
              )}
            </div>
          </div>
        </header>

        {/* Help Popover Banner */}
        {helpOpen && (
          <div className="bg-[var(--vl-surface)] border-b border-[var(--vl-border)] px-6 sm:px-8 py-3">
            <div className="max-w-[1200px] mx-auto flex items-center justify-between gap-4 text-xs text-[var(--vl-ink-secondary)]">
              <span>
                Figures are extracted automatically from your voyage documents and flagged for your
                review. All emissions and EU ETS calculations run deterministically.
              </span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="font-semibold text-[var(--vl-accent)] hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area over Living Chart */}
        <main
          id="main-content"
          className="relative z-10 flex-1 px-6 sm:px-8 pt-6 pb-10 max-w-[1200px] w-full mx-auto space-y-6"
        >
          {/* Editorial Header Zone (Architectural Stepper + Unified H1 + Contextual Actions) */}
          <header className={`space-y-4 pb-2 ${isNightScene ? "" : "border-b border-[#D4D6DC] pb-4"}`}>
            <nav aria-label="Audit workflow steps" className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {STEP_ORDER.map((s, idx) => {
                  const currentIdx = STEP_ORDER.findIndex((item) => item.id === step)
                  const active = s.id === step
                  const completed = Boolean(job) && idx < currentIdx && s.id !== "reading"
                  const canClick = Boolean(job) && s.id !== "reading"
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!canClick && s.id !== "load"}
                      title={
                        !canClick && s.id !== "load"
                          ? "Available after documents are analyzed."
                          : s.label
                      }
                      onClick={() => canClick && navigateStep(s.id)}
                      aria-current={active ? "step" : undefined}
                      className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors min-h-[32px] focus-visible:outline-none focus-visible:ring-2 ${
                        isNightScene
                          ? active
                            ? "bg-white text-[#06122B] font-semibold focus-visible:ring-white"
                            : completed
                              ? "border border-white/25 text-[#F4F7FB] hover:border-white/55 focus-visible:ring-white"
                              : canClick
                                ? "border border-white/25 text-[#B9C7DC] hover:text-white focus-visible:ring-white"
                                : "border border-white/15 text-white/45 cursor-default"
                          : active
                            ? "bg-[#0E1729] text-white font-semibold focus-visible:ring-[#0E1729]"
                            : completed
                              ? "bg-white border border-[#C9CCD4] text-[#0E1729] hover:border-[#0E1729] focus-visible:ring-[#0E1729]"
                              : canClick
                                ? "bg-white border border-[#C9CCD4] text-[#4E5969] hover:text-[#0E1729] focus-visible:ring-[#0E1729]"
                                : "border border-dashed border-[#D0D5DD] text-[#667085] cursor-default"
                      }`}
                    >
                      {completed ? (
                        <Check
                          className={`h-3 w-3 ${isNightScene ? "text-[#2EC4A6]" : "text-[#0E9F6E]"}`}
                          strokeWidth={2.5}
                        />
                      ) : (
                        <span className="font-mono text-[10px] opacity-75">
                          0{idx + 1}
                        </span>
                      )}
                      <span>{s.label}</span>
                    </button>
                  )
                })}
              </div>
              <span
                className={`sr-only sm:not-sr-only font-mono text-[11px] font-medium tabular-nums ${
                  isNightScene ? "text-[#B9C7DC]" : "text-[#4E5969]"
                }`}
              >
                [0{STEP_ORDER.findIndex((item) => item.id === step) + 1} / 0{STEP_ORDER.length}]
              </span>
            </nav>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl space-y-1.5">
                {job && (
                  <div
                    className={`flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.06em] ${
                      isNightScene ? "text-[#B9C7DC]" : "text-[#4E5969]"
                    }`}
                  >
                    <span className={`font-semibold ${isNightScene ? "text-white" : "text-[#0E1729]"}`}>
                      MV Chennai Star
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>V-{reportingYear}-014</span>
                    {job.noon_entries.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {job.noon_entries[0]?.date} – {job.noon_entries[job.noon_entries.length - 1]?.date}
                        </span>
                      </>
                    )}
                  </div>
                )}

                <h1
                  style={{ fontFamily: "var(--font-heading)" }}
                  className={`text-2xl sm:text-[32px] leading-[1.1] font-bold tracking-[-0.03em] select-none ${
                    isNightScene ? "text-[#F4F7FB]" : "text-[#0E1729]"
                  }`}
                >
                  {step === "load" && "New voyage compliance check"}
                  {step === "reading" && "Extracting voyage documents"}
                  {step === "review" && "Review extracted values"}
                  {step === "findings" && "Compliance Findings & EU ETS Cost"}
                  {step === "trust" && "Explanation & Auditable Trust Panel"}
                  {step === "report" && "Draft Compliance Report"}
                </h1>
                <p
                  className={`text-sm leading-relaxed ${
                    isNightScene ? "text-[#B9C7DC]" : "text-[#4E5969]"
                  }`}
                >
                  {step === "load" &&
                    "Upload BDNs, noon reports, and fuel logs to reconcile soundings and estimate EU ETS allowance cost."}
                  {step === "reading" &&
                    "Parsing source documents and running deterministic maritime fuel checks."}
                  {step === "review" &&
                    "Edit any BDN quantity beside its source provenance to recalculate deterministically."}
                  {step === "findings" &&
                    "Deterministic fuel reconciliation, scope-weighted emissions, and EU ETS cost exposure."}
                  {step === "trust" &&
                    "Every figure traced to source documents, regulatory factors, and tool outputs."}
                  {step === "report" &&
                    "Export an auditable draft statement for operator and verifier review."}
                </p>
              </div>

              {/* Unified Step-Level Action Bar (eliminates duplicate headings) */}
              {step === "review" && job && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigateStep("load")}
                    className="rounded-lg border-[#C9CCD4] bg-white text-[#0E1729] min-h-[38px]"
                  >
                    <ArrowLeft className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
                    Load
                  </Button>
                  <Button
                    className="bg-[#0E1729] hover:bg-[#192844] text-white rounded-lg px-4 min-h-[38px]"
                    onClick={() => navigateStep("findings")}
                    disabled={isRecalculating}
                  >
                    {isRecalculating ? "Recalculating..." : "View Findings & Cost"}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              )}

              {step === "findings" && job && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigateStep("review")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#4E5969] hover:text-[#0E1729] px-2 py-1.5"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Review
                  </button>
                  <a
                    href={`/api/report/${job.job_id}?format=html`}
                    download
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-[#C9CCD4] bg-white text-[#0E1729] hover:border-[#0E1729] min-h-[36px]"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                    HTML
                  </a>
                  <a
                    href={`/api/report/${job.job_id}?format=md`}
                    download
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-[#C9CCD4] bg-white text-[#0E1729] hover:border-[#0E1729] min-h-[36px]"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                    MD
                  </a>
                  <Button
                    className="bg-[#0E1729] hover:bg-[#192844] text-white rounded-lg px-4 min-h-[36px] text-xs font-semibold"
                    onClick={() => navigateStep("trust")}
                  >
                    Trust Panel
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                </div>
              )}

              {step === "trust" && job && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigateStep("findings")}
                    className="rounded-lg border-[#C9CCD4] bg-white text-[#0E1729] min-h-[38px]"
                  >
                    <ArrowLeft className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
                    Findings
                  </Button>
                  <Button
                    className="bg-[#0E1729] hover:bg-[#192844] text-white rounded-lg px-4 min-h-[38px]"
                    onClick={() => navigateStep("report")}
                  >
                    Draft Report
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          </header>

          {error && (
            <Alert className="bg-gradient-to-br from-white to-[#FEF2F2] border border-[#FECACA] border-l-4 border-l-[#DC2626] text-[#991B1B] rounded-2xl shadow-[0_4px_14px_-6px_rgba(220,38,38,0.12)]">
              <AlertTriangle className="h-4 w-4 text-[#DC2626]" />
              <AlertTitle className="font-semibold text-[#7F1D1D]">Error</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {job && job.errors.length > 0 && (
            <Alert className="bg-gradient-to-br from-white to-[#FFFBEB] border border-[#FDE68A] border-l-4 border-l-[#D97706] text-[#92400E] rounded-2xl shadow-[0_4px_14px_-6px_rgba(217,119,6,0.1)]">
              <AlertTriangle className="h-4 w-4 text-[#D97706]" />
              <AlertTitle className="font-semibold">Extraction Notice</AlertTitle>
              <AlertDescription>{job.errors.join(" ")}</AlertDescription>
            </Alert>
          )}

          {/* STEP 1: PRODUCTION WORKSPACE HOME */}
          <div
            key={step}
            className={isStepExiting ? "animate-page-exit" : "animate-page-enter"}
          >
          {step === "load" && (
            <LoadWorkspace
              stagedDocs={stagedDocs}
              onAddFiles={addDocs}
              onChangeSlot={(docId, nextSlot) =>
                setStagedDocs((prev) =>
                  prev.map((d) =>
                    d.id === docId ? { ...d, slot: nextSlot, autoSorted: false } : d,
                  ),
                )
              }
              onRemoveDoc={(docId) =>
                setStagedDocs((prev) => prev.filter((d) => d.id !== docId))
              }
              onRunCheck={analyzeStagedFiles}
              onSaveDraft={saveDraft}
              onOpenSampleModal={() => setSampleModalOpen(true)}
              reportingYear={reportingYear}
              onChangeYear={setReportingYear}
              euaPrice={euaPrice}
              onChangeEuaPrice={setEuaPrice}
              useCustomPrice={useCustomPrice}
              onToggleCustomPrice={setUseCustomPrice}
              recentVoyages={recentVoyages}
              onOpenRecentVoyage={(row) => {
                if (row.sampleSetId) {
                  loadSample(row.sampleSetId)
                }
              }}
            />
          )}

          {/* STEP 2: READING */}
          {step === "reading" && (
            <Card className="max-w-xl mx-auto mt-8 bg-white border border-[#D6E0EB] rounded-2xl shadow-[0_8px_24px_-10px_rgba(15,41,66,0.08)]">
              <CardHeader>
                <CardTitle className="text-lg font-semibold text-[#0F2942]">
                  Running Extraction &amp; Deterministic Checks
                </CardTitle>
                <CardDescription className="text-xs text-[#486581]">
                  Gemini structured extraction followed by Python compliance validation
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Progress value={((readingIdx + 1) / READING_STAGES.length) * 100} />
                <ul className="space-y-2.5 text-sm">
                  {READING_STAGES.map((stage, idx) => (
                    <li
                      key={stage}
                      className={`flex items-center gap-2.5 ${
                        idx <= readingIdx ? "text-[#0F2942] font-medium" : "text-[#94A3B8]"
                      }`}
                    >
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          idx < readingIdx
                            ? "text-[#0F8B6D]"
                            : idx === readingIdx
                              ? "text-[#1459B3] animate-pulse"
                              : "text-[#D6E0EB]"
                        }`}
                      />
                      {stage}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* STEP 3: REVIEW */}
          {step === "review" && job && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#4E5969]">
                <span>
                  [LOG] {job.noon_entries.length} daily noon soundings reconciled ·{" "}
                  {job.bdns.length} BDN records extracted
                </span>
                <span className="px-2 py-0.5 rounded border border-[#D4D6DC] bg-white text-[#0E1729]">
                  CSV · PDF Deterministic Merge
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-8">
                  <ReviewTable
                    bdns={job.bdns}
                    activeSource={activeSource}
                    onSelectSource={(ref) => setActiveSource(ref)}
                    onUpdateQuantity={handleUpdateQuantity}
                  />
                </div>
                <Card className="lg:col-span-4 lg:sticky lg:top-20 bg-white border border-[#D4D6DC] rounded-xl shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
                  <CardHeader className="pb-3 border-b border-[#DCDCE0] bg-[#F8F7F4]">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-xs font-mono uppercase tracking-[0.06em] text-[#0E1729] flex items-center gap-2">
                        <FileText className="h-3.5 w-3.5 text-[#E8531D]" />
                        Provenance Inspector
                      </CardTitle>
                      {activeSource && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-[#C9CCD4] bg-white text-[#0E1729]">
                          LINE REF
                        </span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-3.5 text-sm">
                    {activeSource ? (
                      <>
                        <div className="grid grid-cols-2 gap-3 pb-3 border-b border-[#DCDCE0]">
                          <div>
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[#667085] block">
                              Document
                            </span>
                            <span className="font-medium text-xs text-[#0E1729] break-all">
                              {activeSource.source_document}
                            </span>
                          </div>
                          <div>
                            <span className="font-mono text-[10px] uppercase tracking-wider text-[#667085] block">
                              Location
                            </span>
                            <span className="text-xs text-[#4E5969]">
                              {activeSource.source_location}
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#667085] block mb-1.5">
                            Extracted Evidence Snippet
                          </span>
                          <div className="p-3 rounded-lg bg-[#F8F7F4] border border-[#DCDCE0] font-mono text-xs break-words leading-relaxed text-[#0E1729]">
                            {activeSource.raw_text_snippet}
                          </div>
                        </div>
                        {job.sample_set && (
                          <a
                            href={`/api/sample-file/${job.sample_set}/${activeSource.source_document}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#C9CCD4] bg-white hover:border-[#0E1729] text-[#0E1729] py-2 text-xs font-semibold transition-colors"
                          >
                            Open original {activeSource.source_document} ↗
                          </a>
                        )}
                      </>
                    ) : (
                      <p className="text-[#667085] text-xs">
                        Select any provenance link in the table to inspect its raw evidence snippet.
                      </p>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {/* STEP 4: THE VOYAGE LEDGER (FINDINGS & COST) */}
          {step === "findings" && job && (
            <div className="space-y-5">
              {/* Verification Seal */}
              <VerificationSeal
                anomalies={job.engine_result.anomalies}
                onInspectSource={(ref) => {
                  setActiveSource(ref)
                  navigateStep("review")
                }}
              />

              {/* Hero Cost + Satellite KPIs (or Skeleton while recalculating) */}
              {isRecalculating ? (
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-5" aria-busy="true">
                  <div className="lg:col-span-2 h-44 rounded-xl bg-[#E4E5E9] animate-pulse" />
                  <div className="lg:col-span-1 h-44 rounded-xl bg-[#E4E5E9] animate-pulse" />
                  <div className="lg:col-span-1 h-44 rounded-xl bg-[#E4E5E9] animate-pulse" />
                </div>
              ) : (
                <KpiCards
                  engineResult={job.engine_result}
                  euaPrice={euaPrice}
                  reportingYear={reportingYear}
                  calculatedAt={
                    job.calculated_at
                      ? job.calculated_at.replace("T", " ").slice(0, 19) + " UTC"
                      : undefined
                  }
                  onOpenTrustPanel={() => navigateStep("trust")}
                />
              )}

              {/* Signature Scope Ribbon + Per-Grade Stacked Chart */}
              <CostChart consumptionByGrade={job.engine_result.consumption_by_grade} />
            </div>
          )}

          {/* STEP 5: EXPLANATION & TRUST PANEL */}
          {step === "trust" && job && (
            <div className="space-y-5">
              <Card className="bg-white border border-[#D4D6DC] border-l-4 border-l-[#0E1729] rounded-xl shadow-[0_1px_2px_rgba(14,23,41,0.04)] overflow-hidden">
                <CardHeader className="border-b border-[#DCDCE0] bg-[#F8F7F4]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-sm font-semibold text-[#0E1729] flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[#E8531D]">[SUMMARY]</span>
                      <span>Plain-Language Operations Summary</span>
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="border border-[#C9CCD4] bg-white text-[#4E5969] py-1 px-2.5 font-mono text-[11px] rounded">
                        Source: {job.explanation.explanation_source}
                      </span>
                      <span className="inline-flex items-center bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] py-1 px-2.5 font-mono text-[11px] font-medium rounded">
                        <ShieldCheck className="mr-1.5 h-3.5 w-3.5 text-[#0E9F6E]" />
                        {job.explanation.verified_numbers_count} numbers traced
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-4">
                  <p className="text-base leading-relaxed text-[#0E1729]">
                    {job.explanation.summary}
                  </p>
                  <p className="font-mono text-[11px] text-[#4E5969] bg-[#F8F7F4] border border-[#DCDCE0] rounded-lg px-3.5 py-2">
                    SCOPE NOTE // CO2 only. CH4, N2O, FuelEU and CII are excluded from this draft ledger.
                  </p>
                  {job.explanation.citations.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-3 border-t border-[#DCDCE0]">
                      {job.explanation.citations.map((c, idx) => (
                        <Button
                          key={idx}
                          variant="outline"
                          size="sm"
                          className="rounded-lg border-[#C9CCD4] bg-[#F8F7F4] text-[#0E1729] hover:border-[#0E1729] font-mono text-xs transition-colors"
                          onClick={() => {
                            setActiveSource(c)
                            navigateStep("review")
                          }}
                        >
                          <FileText className="mr-1.5 h-3.5 w-3.5 text-[#1558B0]" />
                          {c.source_document} ({c.source_location})
                        </Button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Tabs defaultValue="factors">
                <TabsList className="bg-white border border-[#D4D6DC] rounded-lg p-1">
                  <TabsTrigger value="factors" className="rounded-md font-mono text-xs">
                    Factors &amp; Assumptions
                  </TabsTrigger>
                  <TabsTrigger value="formulas" className="rounded-md font-mono text-xs">
                    Formulas
                  </TabsTrigger>
                  <TabsTrigger value="trace" className="rounded-md font-mono text-xs">
                    Agent Trace ({job.agent_trace.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="factors">
                  <Card className="bg-white border border-[#D4D6DC] rounded-xl shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
                    <CardContent className="pt-5 space-y-2.5">
                      {job.engine_result.assumptions.map((a) => (
                        <div
                          key={a.name}
                          className="flex flex-wrap items-center justify-between border-b border-[#DCDCE0] pb-2.5 text-sm"
                        >
                          <div>
                            <span className="font-medium text-[#0E1729]">{a.name}:</span>{" "}
                            <span className="font-mono tabular-nums text-[#4E5969]">
                              {a.value} {a.unit ?? ""}
                            </span>
                            <div className="text-xs text-[#667085]">{a.source}</div>
                          </div>
                          <span className="font-mono text-[11px] border border-[#D4D6DC] text-[#4E5969] bg-[#F8F7F4] px-2 py-0.5 rounded">
                            {a.verified ? `Verified ${a.last_verified}` : a.last_verified}
                          </span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="formulas">
                  <Card className="bg-white border border-[#D4D6DC] rounded-xl shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
                    <CardContent className="pt-5 space-y-2 font-mono text-xs text-[#0E1729]">
                      {[
                        "tCO2 = fuel_consumed_mt × emission_factor_tco2_per_t",
                        "in_scope_tCO2 = Σ(leg_tCO2 × scope_weight)",
                        "ETS_cost_EUR = in_scope_tCO2 × phase_in × eua_price_eur",
                        "reconcile_delta_pct = (logged_mt - bdn_mt) / bdn_mt × 100",
                        "ROB_expected = ROB_prev + received_mt - consumed_mt (tol ±0.1 MT)",
                      ].map((eq, idx) => (
                        <div
                          key={eq}
                          className="bg-[#F8F7F4] border border-[#DCDCE0] rounded-lg px-3.5 py-2.5 flex items-center gap-3"
                        >
                          <span className="text-[#E8531D] font-semibold">[0{idx + 1}]</span>
                          <span>{eq}</span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="trace">
                  <Card className="bg-white border border-[#D4D6DC] rounded-xl shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
                    <CardContent className="pt-5 space-y-3">
                      {job.agent_trace.map((t, idx) => (
                        <div
                          key={idx}
                          className="border border-[#DCDCE0] rounded-lg p-3 text-xs space-y-1 bg-[#F8F7F4]"
                        >
                          <div className="flex justify-between font-medium text-[#0E1729]">
                            <span>
                              0{idx + 1}. {t.tool_name}
                            </span>
                            <span className="font-mono tabular-nums text-[#4E5969]">
                              {t.duration_ms} ms{" "}
                              {t.fallback_used ? "(deterministic)" : "(Gemini tool)"}
                            </span>
                          </div>
                          <div className="font-mono text-[#4E5969] break-all">
                            Inputs: {JSON.stringify(t.inputs)}
                          </div>
                          <div className="font-mono text-[#0E1729] break-all">
                            Outputs: {JSON.stringify(t.outputs)}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>
            </div>
          )}

          {/* STEP 6: REPORT */}
          {step === "report" && job && (
            <Card className="max-w-2xl mx-auto bg-white border border-[#C9CCD4] rounded-xl shadow-[0_8px_24px_-12px_rgba(14,23,41,0.12)] overflow-hidden">
              <CardHeader className="border-b border-[#DCDCE0] bg-[#F8F7F4]">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base font-semibold text-[#0E1729] flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#0E1729] text-white flex items-center justify-center">
                      <FileSpreadsheet className="h-4 w-4" />
                    </span>
                    Download Draft Compliance Report
                  </CardTitle>
                  <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-[#C9CCD4] bg-white text-[#4E5969]">
                    JOB {job.job_id.slice(0, 8)}
                  </span>
                </div>
                <CardDescription className="text-xs text-[#4E5969]">
                  Draft for operator and accredited verifier review; contains engine outputs and source citations.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                {job.input_hashes && Object.keys(job.input_hashes).length > 0 && (
                  <div className="rounded-lg border border-[#DCDCE0] bg-[#F8F7F4] p-3 space-y-1.5">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#4E5969]">
                      SHA-256 Input Integrity Manifest
                    </div>
                    {Object.entries(job.input_hashes).map(([fname, digest]) => (
                      <div
                        key={fname}
                        className="flex items-center justify-between gap-4 font-mono text-[11px] text-[#0E1729]"
                      >
                        <span className="truncate">{fname}</span>
                        <span className="text-[#4E5969] shrink-0">{digest.slice(0, 16)}…</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  <a href={`/api/report/${job.job_id}?format=html`} download>
                    <Button
                      size="lg"
                      className="bg-[#0E1729] hover:bg-[#192844] text-white rounded-lg px-5 font-semibold"
                    >
                      <Download className="mr-2 h-4 w-4" />
                      Download Draft Report (HTML)
                    </Button>
                  </a>
                  <a href={`/api/report/${job.job_id}?format=md`} download>
                    <Button
                      size="lg"
                      variant="outline"
                      className="border-[#C9CCD4] text-[#0E1729] hover:border-[#0E1729] rounded-lg px-5 font-semibold"
                    >
                      <Download className="mr-2 h-4 w-4" />
                      Download Markdown
                    </Button>
                  </a>
                </div>
              </CardContent>
            </Card>
          )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--vl-surface)] border-t border-[var(--vl-border)] flex items-center justify-around px-2 py-1.5"
      >
        {[
          { label: "Workspace", icon: Home, target: "load" as Step, enabled: true, active: step === "load" },
          { label: "Findings", icon: BarChart3, target: "findings" as Step, enabled: Boolean(job), active: step === "findings" },
          { label: "Trust", icon: ShieldCheck, target: "trust" as Step, enabled: Boolean(job), active: step === "trust" },
          { label: "Report", icon: FileSpreadsheet, target: "report" as Step, enabled: Boolean(job), active: step === "report" },
        ].map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.label}
              type="button"
              disabled={!item.enabled}
              onClick={() => item.enabled && navigateStep(item.target)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium min-h-[44px] justify-center ${
                item.active
                  ? "text-[var(--vl-accent)] font-semibold"
                  : item.enabled
                    ? "text-[var(--vl-ink-secondary)]"
                    : "text-[#98A2B3]"
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.5} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      {/* Sample Voyage Selection Modal */}
      <SampleVoyageModal
        open={sampleModalOpen}
        onClose={() => setSampleModalOpen(false)}
        onSelect={loadSample}
      />

      {/* Docked Compliance Assistant Panel ("Margin Notes on the Ledger") */}
      <ChatPanel
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        job={job}
        stepLabel={STEP_ORDER.find((s) => s.id === step)?.label ?? "Load"}
        reportingYear={reportingYear}
        euaPrice={euaPrice}
        onInspectSource={(ref) => {
          setActiveSource(ref)
          if (job) navigateStep("review")
        }}
      />
    </div>
  )
}

export default App
