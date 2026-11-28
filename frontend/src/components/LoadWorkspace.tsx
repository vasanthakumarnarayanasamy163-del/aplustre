import { useRef, useState, type DragEvent, type KeyboardEvent } from "react"
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Lock,
  Plus,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export type SlotKey = "bdn" | "noon" | "csv"

export interface StagedDoc {
  id: string
  file: File
  slot: SlotKey
  autoSorted: boolean
  progress: number
  error?: string
}

export interface RecentVoyageRow {
  id: string
  voyage: string
  vessel: string
  period: string
  status: "Draft" | "Clean" | "Needs review"
  updatedAt: string
  sampleSetId?: string
}

interface LoadWorkspaceProps {
  stagedDocs: StagedDoc[]
  onAddFiles: (files: FileList | null, targetSlot?: SlotKey) => void
  onChangeSlot: (docId: string, nextSlot: SlotKey) => void
  onRemoveDoc: (docId: string) => void
  onRunCheck: () => void
  onSaveDraft: () => void
  onOpenSampleModal: () => void
  reportingYear: number
  onChangeYear: (year: number) => void
  euaPrice: number
  onChangeEuaPrice: (price: number) => void
  useCustomPrice: boolean
  onToggleCustomPrice: (custom: boolean) => void
  recentVoyages: RecentVoyageRow[]
  onOpenRecentVoyage: (row: RecentVoyageRow) => void
  readOnly?: boolean
}

const SLOT_DEFS: {
  key: SlotKey
  title: string
  hint: string
  accept: string
  acceptLabel: string
  multiple: boolean
  icon: typeof FileText
}[] = [
  {
    key: "bdn",
    title: "Bunker Delivery Notes (BDN)",
    hint: "BDN: one per bunkering. PDF or photo.",
    accept: ".pdf,.png,.jpg,.jpeg",
    acceptLabel: "PDF, PNG, JPG · Multiple files",
    multiple: true,
    icon: FileText,
  },
  {
    key: "noon",
    title: "Noon Reports",
    hint: "Noon Reports: all days of the voyage.",
    accept: ".pdf",
    acceptLabel: "PDF · Multiple files",
    multiple: true,
    icon: FileText,
  },
  {
    key: "csv",
    title: "Fuel Log",
    hint: "Fuel Log: CSV with date, grade, ROB.",
    accept: ".csv",
    acceptLabel: "CSV (comma or semicolon) · One file",
    multiple: false,
    icon: FileSpreadsheet,
  },
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function LoadWorkspace({
  stagedDocs,
  onAddFiles,
  onChangeSlot,
  onRemoveDoc,
  onRunCheck,
  onSaveDraft,
  onOpenSampleModal,
  reportingYear,
  onChangeYear,
  euaPrice,
  onChangeEuaPrice,
  useCustomPrice,
  onToggleCustomPrice,
  recentVoyages,
  onOpenRecentVoyage,
  readOnly = false,
}: LoadWorkspaceProps) {
  const [globalDrag, setGlobalDrag] = useState(false)
  const [slotDrag, setSlotDrag] = useState<SlotKey | null>(null)
  const [showFormulaHelp, setShowFormulaHelp] = useState(false)
  const [showPrivacyMore, setShowPrivacyMore] = useState(false)
  const [draftSavedNotice, setDraftSavedNotice] = useState(false)
  const [sortAsc, setSortAsc] = useState(false)

  const globalInputRef = useRef<HTMLInputElement | null>(null)
  const slotInputRefs = useRef<Record<SlotKey, HTMLInputElement | null>>({
    bdn: null,
    noon: null,
    csv: null,
  })

  const validDocsBySlot: Record<SlotKey, StagedDoc[]> = {
    bdn: stagedDocs.filter((d) => d.slot === "bdn" && !d.error),
    noon: stagedDocs.filter((d) => d.slot === "noon" && !d.error),
    csv: stagedDocs.filter((d) => d.slot === "csv" && !d.error),
  }
  const allDocsBySlot: Record<SlotKey, StagedDoc[]> = {
    bdn: stagedDocs.filter((d) => d.slot === "bdn"),
    noon: stagedDocs.filter((d) => d.slot === "noon"),
    csv: stagedDocs.filter((d) => d.slot === "csv"),
  }

  const readySlots = SLOT_DEFS.filter(
    (s) => validDocsBySlot[s.key].length > 0 && validDocsBySlot[s.key].every((d) => d.progress >= 100),
  )
  const missingSlots = SLOT_DEFS.filter((s) => validDocsBySlot[s.key].length === 0)
  const isUploading = stagedDocs.some((d) => !d.error && d.progress < 100)
  const priceInvalid = !Number.isFinite(euaPrice) || euaPrice <= 0
  const priceRangeWarning = !priceInvalid && (euaPrice < 10 || euaPrice > 300)
  const canRun = !readOnly && missingSlots.length === 0 && !isUploading && !priceInvalid

  const phaseInPct =
    reportingYear <= 2024 ? 40 : reportingYear === 2025 ? 70 : 100

  function handleGlobalDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setGlobalDrag(false)
    if (!readOnly) onAddFiles(e.dataTransfer.files)
  }

  function handleGlobalKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      globalInputRef.current?.click()
    }
  }

  const sortedRecent = [...recentVoyages].sort((a, b) =>
    sortAsc
      ? a.updatedAt.localeCompare(b.updatedAt)
      : b.updatedAt.localeCompare(a.updatedAt),
  )

  return (
    <div className="space-y-8">
      {/* Read-Only Permission Banner (Section 6) */}
      {readOnly && (
        <div
          role="status"
          className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]"
        >
          Your account has read-only permissions. Document uploads and compliance runs are disabled.
        </div>
      )}

      {/* 3.4 Main Content: 2-Column Asymmetric Grid (Parameters above Documents on <1024px) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* RIGHT COLUMN (Parameters + Data Handling) — order-1 on mobile, order-2 on desktop */}
        <aside className="lg:col-span-4 order-1 lg:order-2 space-y-4">
          {/* ParametersCard */}
          <section
            aria-label="Calculation parameters"
            className="bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-5 shadow-[var(--vl-shadow)] space-y-4 aw-reveal-2"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--vl-border)] pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[02]</span>
                <h2 className="text-sm font-semibold text-[var(--vl-ink)] whitespace-nowrap">
                  Parameters
                </h2>
              </div>
              <button
                type="button"
                aria-expanded={showFormulaHelp}
                onClick={() => setShowFormulaHelp((v) => !v)}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--vl-accent)] hover:underline whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded"
              >
                <HelpCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                Formula
              </button>
            </div>

            {showFormulaHelp && (
              <div className="rounded-lg border border-[var(--vl-border)] bg-[var(--vl-surface-muted)] p-3 text-xs text-[var(--vl-ink-secondary)] space-y-1">
                <div className="font-semibold text-[var(--vl-ink)]">EU ETS Cost Formula</div>
                <div className="font-mono text-[11px] text-[var(--vl-ink)]">
                  in-scope tCO2 &times; phase-in &times; EUA price
                </div>
                <p>Figures are extracted automatically and flagged for your review before calculation.</p>
              </div>
            )}

            {/* Reporting Year */}
            <div className="space-y-1.5">
              <label
                htmlFor="vl-year-select"
                className="block text-xs font-semibold text-[var(--vl-ink)]"
              >
                Reporting year
              </label>
              <select
                id="vl-year-select"
                disabled={readOnly}
                value={reportingYear}
                onChange={(e) => onChangeYear(Number(e.target.value))}
                className="w-full h-10 rounded-lg border border-[#C9CCD4] bg-[var(--vl-surface)] px-3 text-sm font-medium text-[var(--vl-ink)] tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--vl-ink)]"
              >
                <option value={2024}>2024</option>
                <option value={2025}>2025</option>
                <option value={2026}>2026</option>
                <option value={2027}>2027</option>
              </select>
              <p className="font-mono text-[11px] text-[var(--vl-ink-secondary)] tabular-nums">
                {reportingYear}: {phaseInPct}% phase-in surrendered
              </p>
            </div>

            {/* EUA Price */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="vl-eua-input"
                  className="block text-xs font-semibold text-[var(--vl-ink)] whitespace-nowrap"
                >
                  EUA price
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--vl-ink-secondary)] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={useCustomPrice}
                    onChange={(e) => {
                      const next = e.target.checked
                      onToggleCustomPrice(next)
                      if (!next) onChangeEuaPrice(70.0)
                    }}
                    className="rounded border-[var(--vl-border)] text-[var(--vl-ink)] focus:ring-[var(--vl-ink)]"
                  />
                  Override
                </label>
              </div>

              <div className="relative flex items-center">
                <Input
                  id="vl-eua-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  disabled={readOnly || !useCustomPrice}
                  aria-describedby="vl-eua-hint"
                  value={euaPrice}
                  onChange={(e) => onChangeEuaPrice(parseFloat(e.target.value))}
                  className="h-10 pr-24 text-sm font-mono font-medium tabular-nums border-[#C9CCD4] text-[var(--vl-ink)] focus-visible:ring-[var(--vl-ink)] disabled:bg-[var(--vl-surface-muted)] disabled:text-[var(--vl-ink)]"
                />
                <span className="pointer-events-none absolute right-3 font-mono text-[11px] font-medium text-[var(--vl-ink-secondary)]">
                  EUR / tCO2
                </span>
              </div>

              <p id="vl-eua-hint" className="text-[11px] text-[var(--vl-ink-secondary)]">
                {useCustomPrice
                  ? "Manual operator override active."
                  : "Ref: EU ETS Index · 12 Jan 2026"}
              </p>

              {priceInvalid && (
                <p role="alert" className="text-xs font-medium text-[var(--vl-danger)]">
                  Enter a positive EUA price (greater than EUR 0.00).
                </p>
              )}
              {priceRangeWarning && (
                <p role="status" className="text-xs font-medium text-[var(--vl-warning)]">
                  Price is outside typical EUR 10–300 market range. Verify before running.
                </p>
              )}
            </div>
          </section>

          {/* DataHandlingNote */}
          <section
            aria-label="Data handling policy"
            className="bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-4 shadow-[var(--vl-shadow)] space-y-2 aw-reveal-3"
          >
            <div className="flex items-start gap-2.5">
              <Lock className="h-4 w-4 text-[var(--vl-ink-secondary)] shrink-0 mt-0.5" strokeWidth={1.5} />
              <div className="text-xs text-[var(--vl-ink-secondary)] leading-relaxed">
                Encrypted in transit &amp; at rest. Never used to train models.{" "}
                <button
                  type="button"
                  onClick={() => setShowPrivacyMore((v) => !v)}
                  className="font-semibold text-[var(--vl-accent)] hover:underline"
                >
                  {showPrivacyMore ? "Hide" : "Details"}
                </button>
              </div>
            </div>
            {showPrivacyMore && (
              <p className="text-xs text-[var(--vl-ink-secondary)] pt-2 border-t border-[var(--vl-border)] leading-relaxed">
                Uploaded BDNs, noon reports, and CSV fuel logs are retained up to 30 days solely for
                deterministic reconciliation and EU ETS allowance estimation.
              </p>
            )}
          </section>
        </aside>

        {/* LEFT COLUMN (Primary: Document Checklist Card) — order-2 on mobile, order-1 on desktop */}
        <section
          aria-label="Voyage documents checklist"
          className="lg:col-span-8 order-2 lg:order-1 bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl shadow-[var(--vl-shadow)] overflow-hidden aw-reveal-1"
        >
          {/* Global Drop Zone Wrapper */}
          <div
            role="region"
            tabIndex={0}
            aria-label="Document drop zone. Press Enter or Space to browse files."
            onKeyDown={handleGlobalKeyDown}
            onDragOver={(e) => {
              e.preventDefault()
              setGlobalDrag(true)
            }}
            onDragLeave={() => setGlobalDrag(false)}
            onDrop={handleGlobalDrop}
            className={`p-6 space-y-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--vl-accent)] ${
              globalDrag ? "bg-[var(--vl-accent-soft)]" : ""
            }`}
          >
            <input
              ref={globalInputRef}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.csv"
              className="hidden"
              onChange={(e) => {
                onAddFiles(e.target.files)
                e.target.value = ""
              }}
            />

            <div className="flex items-center justify-between gap-3 border-b border-[var(--vl-border)] pb-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[01]</span>
                  <h2 className="text-sm sm:text-base font-semibold text-[var(--vl-ink)]">
                    Required voyage documents
                  </h2>
                </div>
                <p className="text-xs text-[var(--vl-ink-secondary)] mt-0.5">
                  Drop files anywhere to auto-sort into slots, or add files per slot (max 10 MB).
                </p>
              </div>
              <button
                type="button"
                onClick={() => globalInputRef.current?.click()}
                disabled={readOnly}
                className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--vl-ink)] border border-[#C9CCD4] hover:border-[var(--vl-ink)] bg-[var(--vl-surface-muted)] rounded-lg px-3 py-1.5 whitespace-nowrap shrink-0 min-h-[36px] transition-colors"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
                Browse all
              </button>
            </div>

            {/* 3 Document Slots */}
            <div className="divide-y divide-[var(--vl-border)] border border-[var(--vl-border)] rounded-xl overflow-hidden">
              {SLOT_DEFS.map((slot) => {
                const Icon = slot.icon
                const docs = allDocsBySlot[slot.key]
                const hasValid = validDocsBySlot[slot.key].length > 0
                const isDragOver = slotDrag === slot.key

                return (
                  <div
                    key={slot.key}
                    role="region"
                    aria-label={slot.title}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setSlotDrag(slot.key)
                    }}
                    onDragLeave={(e) => {
                      e.stopPropagation()
                      setSlotDrag(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setSlotDrag(null)
                      if (!readOnly) onAddFiles(e.dataTransfer.files, slot.key)
                    }}
                    className={`p-4 space-y-3 transition-colors ${
                      isDragOver ? "bg-[var(--vl-accent-soft)]" : "bg-[var(--vl-surface)]"
                    }`}
                  >
                    <input
                      ref={(el) => {
                        slotInputRefs.current[slot.key] = el
                      }}
                      type="file"
                      multiple={slot.multiple}
                      accept={slot.accept}
                      className="hidden"
                      onChange={(e) => {
                        onAddFiles(e.target.files, slot.key)
                        e.target.value = ""
                      }}
                    />

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            hasValid
                              ? "bg-[var(--vl-success-bg)] border-[#A7F3D0] text-[var(--vl-success)]"
                              : "bg-[var(--vl-surface-muted)] border-[var(--vl-border)] text-[var(--vl-ink-secondary)]"
                          }`}
                        >
                          {hasValid ? (
                            <Check className="h-4 w-4" strokeWidth={2} />
                          ) : (
                            <Icon className="h-4 w-4" strokeWidth={1.5} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--vl-ink)]">
                              {slot.title}
                            </span>
                            <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-[#DCDCE0] text-[var(--vl-ink-secondary)] bg-[var(--vl-surface-muted)]">
                              Req
                            </span>
                          </div>
                          <p className="text-xs text-[var(--vl-ink-secondary)] mt-0.5">
                            {slot.hint}{" "}
                            <span className="text-[var(--vl-ink-secondary)]">
                              ({slot.acceptLabel})
                            </span>
                          </p>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={readOnly}
                        onClick={() => slotInputRefs.current[slot.key]?.click()}
                        className="rounded-lg border-[#C9CCD4] text-[var(--vl-ink)] hover:border-[var(--vl-ink)] hover:bg-[var(--vl-surface-muted)] min-h-[38px] whitespace-nowrap shrink-0"
                      >
                        <Plus className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.5} />
                        {docs.length > 0 && !slot.multiple ? "Replace" : "Add files"}
                      </Button>
                    </div>

                    {/* Uploaded / Uploading / Error File Rows */}
                    {docs.length > 0 && (
                      <ul className="space-y-2 pl-11" aria-live="polite">
                        {docs.map((doc) => (
                          <li
                            key={doc.id}
                            className={`rounded-lg border px-3 py-2 text-xs ${
                              doc.error
                                ? "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]"
                                : "border-[var(--vl-border)] bg-[var(--vl-surface-muted)] text-[var(--vl-ink)]"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-mono font-medium truncate">
                                  {doc.file.name}
                                </span>
                                <span className="text-[var(--vl-ink-secondary)] tabular-nums">
                                  {formatBytes(doc.file.size)}
                                </span>
                                {doc.autoSorted && !doc.error && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--vl-ink-secondary)]">
                                    · Sorted as {slot.key.toUpperCase()}
                                    <select
                                      aria-label={`Change document slot for ${doc.file.name}`}
                                      value={doc.slot}
                                      onChange={(e) =>
                                        onChangeSlot(doc.id, e.target.value as SlotKey)
                                      }
                                      className="bg-transparent font-semibold text-[var(--vl-accent)] underline cursor-pointer focus:outline-none"
                                    >
                                      <option value="bdn">BDN</option>
                                      <option value="noon">Noon Report</option>
                                      <option value="csv">Fuel Log</option>
                                    </select>
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                aria-label={`Remove ${doc.file.name}`}
                                onClick={() => onRemoveDoc(doc.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vl-ink-secondary)] hover:text-[var(--vl-danger)] p-1"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                                Remove
                              </button>
                            </div>

                            {!doc.error && doc.progress < 100 && (
                              <div className="mt-2">
                                <div
                                  role="progressbar"
                                  aria-valuenow={doc.progress}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  className="h-1.5 w-full rounded bg-[#E4E7EC] overflow-hidden"
                                >
                                  <div
                                    className="h-full bg-[var(--vl-accent)] transition-all duration-150"
                                    style={{ width: `${doc.progress}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {doc.error && (
                              <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#991B1B]">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                                <span>{doc.error}</span>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Pre-flight summary + Sample Voyage Link */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div
                aria-live="polite"
                className="font-medium text-[var(--vl-ink)]"
              >
                {missingSlots.length === 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[var(--vl-success)] font-semibold">
                    <Check className="h-4 w-4" strokeWidth={2} />
                    {readySlots.length} of 3 documents ready
                  </span>
                ) : (
                  <span className="text-[var(--vl-ink-secondary)]">
                    Missing:{" "}
                    <span className="font-semibold text-[var(--vl-ink)]">
                      {missingSlots.map((m) => m.title).join(", ")}
                    </span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenSampleModal}
                className="text-xs font-semibold text-[var(--vl-accent)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded py-1"
              >
                Try with a sample voyage
              </button>
            </div>
          </div>

          {/* Primary Action Bar (sticky on mobile) */}
          <div className="sticky bottom-0 z-10 bg-[var(--vl-surface-muted)] border-t border-[var(--vl-border)] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--vl-ink-secondary)]">
              {canRun
                ? "Usually takes about a minute."
                : isUploading
                  ? "Waiting for file uploads to complete…"
                  : missingSlots.length > 0
                    ? `Add ${missingSlots.map((m) => m.title).join(" and ")} to continue.`
                    : "Fix the EUA price error to continue."}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={readOnly || stagedDocs.length === 0}
                onClick={() => {
                  onSaveDraft()
                  setDraftSavedNotice(true)
                  window.setTimeout(() => setDraftSavedNotice(false), 2400)
                }}
                className="rounded-lg border-[#C9CCD4] bg-[var(--vl-surface)] text-[var(--vl-ink)] disabled:opacity-45 min-h-[42px]"
              >
                {draftSavedNotice ? "Draft saved" : "Save as draft"}
              </Button>
              <Button
                type="button"
                disabled={!canRun}
                onClick={onRunCheck}
                className="bg-[#0E1729] hover:bg-[#192844] disabled:bg-[#E4E5E9] disabled:text-[#667085] disabled:border disabled:border-[#C9CCD4] text-white rounded-lg px-5 min-h-[42px] font-semibold transition-colors"
              >
                Run compliance check
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* Swiss Editorial Workflow Strip */}
      <section
        aria-label="How Aplustre works"
        className="border-y border-[#D4D6DC] bg-white/75 backdrop-blur-xs rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DCDCE0] text-xs"
      >
        {[
          { n: "01", title: "Upload", desc: "BDNs, noon reports & CSV log" },
          { n: "02", title: "Review", desc: "Verify extracted values beside source" },
          { n: "03", title: "Findings", desc: "Reconcile fuel & compute EU ETS cost" },
          { n: "04", title: "Report", desc: "Export auditable draft statement" },
        ].map((item) => (
          <div key={item.n} className="p-4 space-y-1">
            <div className="flex items-center gap-2 font-semibold text-[var(--vl-ink)]">
              <span className="font-mono text-[10px] text-[#E8531D]">[{item.n}]</span>
              <span>{item.title}</span>
            </div>
            <div className="text-[var(--vl-ink-secondary)]">{item.desc}</div>
          </div>
        ))}
      </section>

      {/* 3.5 Below the fold: Recent Work Table */}
      <section aria-label="Recent voyages and drafts" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--vl-ink)]">
            Recent voyages &amp; drafts
          </h2>
          <button
            type="button"
            onClick={() => setSortAsc((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)]"
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.5} />
            Sort by updated
          </button>
        </div>

        <div className="bg-[var(--vl-surface)] border border-[var(--vl-border)] rounded-2xl overflow-x-auto shadow-[var(--vl-shadow)]">
          {sortedRecent.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--vl-ink-secondary)]">
              No voyages yet. Your completed checks will appear here.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--vl-border)] bg-[var(--vl-surface-muted)] text-[var(--vl-ink-secondary)]">
                  <th className="py-3 px-4 font-semibold">Voyage / Route</th>
                  <th className="py-3 px-4 font-semibold">Vessel</th>
                  <th className="py-3 px-4 font-semibold">Period</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Last updated</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vl-border)] text-[var(--vl-ink)]">
                {sortedRecent.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--vl-surface-muted)] transition-colors">
                    <td className="py-3 px-4 font-medium">{row.voyage}</td>
                    <td className="py-3 px-4 text-[var(--vl-ink-secondary)]">{row.vessel}</td>
                    <td className="py-3 px-4 tabular-nums text-[var(--vl-ink-secondary)]">
                      {row.period}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          row.status === "Clean"
                            ? "bg-[var(--vl-success-bg)] text-[var(--vl-success)]"
                            : row.status === "Needs review"
                              ? "bg-[var(--vl-warning-bg)] text-[var(--vl-warning)]"
                              : "bg-[var(--vl-surface-muted)] text-[var(--vl-ink-secondary)] border border-[var(--vl-border)]"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-[var(--vl-ink-secondary)]">
                      {row.updatedAt}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenRecentVoyage(row)}
                        className="font-semibold text-[var(--vl-accent)] hover:underline"
                      >
                        {row.status === "Draft" ? "Resume" : "Open report"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
