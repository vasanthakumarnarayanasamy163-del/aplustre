import { useState } from "react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { ChevronDown, ChevronUp } from "lucide-react"

interface CostChartProps {
  consumptionByGrade: Record<string, Record<string, number>>
}

const FACTORS: Record<string, number> = {
  VLSFO: 3.151,
  MGO: 3.206,
  HSFO: 3.114,
  LNG: 2.75,
  OTHER: 3.151,
}

type ScopeId = "at_berth_eu" | "extra_eu_voyage" | "outside_scope"

const SCOPES: {
  id: ScopeId
  label: string
  short: string
  rule: string
  dataKey: "EU Berth (100%)" | "Extra-EU (50%)" | "Outside (0%)"
  fillType: "solid" | "hatch" | "outline"
  strokeColor: string
}[] = [
  {
    id: "at_berth_eu",
    label: "EU Berth / Intra-EU (100% scope)",
    short: "EU Berth (100%)",
    rule: "Solid · 100% weighted",
    dataKey: "EU Berth (100%)",
    fillType: "solid",
    strokeColor: "#1558B0",
  },
  {
    id: "extra_eu_voyage",
    label: "Extra-EU Voyage (50% scope)",
    short: "Extra-EU (50%)",
    rule: "Diagonal hatch · 50% weighted",
    dataKey: "Extra-EU (50%)",
    fillType: "hatch",
    strokeColor: "#1558B0",
  },
  {
    id: "outside_scope",
    label: "Outside Scope (0%)",
    short: "Outside (0%)",
    rule: "Outline only · 0% weighted",
    dataKey: "Outside (0%)",
    fillType: "outline",
    strokeColor: "#667085",
  },
]

interface TooltipPayloadItem {
  name?: string
  value?: number
}

function LedgerTooltip({
  active,
  payload,
  label,
  unitLabel,
  grandTotal,
}: {
  active?: boolean
  payload?: TooltipPayloadItem[]
  label?: string
  unitLabel: string
  grandTotal: number
}) {
  if (!active || !payload || payload.length === 0) return null
  const gradeSum = payload.reduce((acc, p) => acc + (Number(p.value) || 0), 0)
  const sharePct = grandTotal > 0 ? (gradeSum / grandTotal) * 100 : 0

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white px-3.5 py-2.5 shadow-[0_4px_12px_rgba(16,24,40,0.12)] text-xs min-w-[230px]">
      <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-1.5 mb-2">
        <span className="font-semibold text-[#0B1F44]">{label}</span>
        <span className="font-semibold text-[#1558B0] tabular-nums">
          {gradeSum} {unitLabel} ({sharePct.toFixed(1)}%)
        </span>
      </div>
      <div className="space-y-1">
        {payload.map((entry) => {
          const val = Number(entry.value ?? 0)
          const rowShare = grandTotal > 0 ? (val / grandTotal) * 100 : 0
          return (
            <div key={entry.name} className="flex items-center justify-between gap-4">
              <span className="text-[#475467]">{entry.name}</span>
              <span className="font-medium text-[#0B1F44] tabular-nums">
                {val} {unitLabel} · {rowShare.toFixed(1)}%
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function CostChart({ consumptionByGrade }: CostChartProps) {
  const [metric, setMetric] = useState<"tco2" | "mt">("tco2")
  const [hoveredScope, setHoveredScope] = useState<ScopeId | null>(null)
  const [tableOpen, setTableOpen] = useState(false)
  const [visibleScopes, setVisibleScopes] = useState<Record<ScopeId, boolean>>({
    at_berth_eu: true,
    extra_eu_voyage: true,
    outside_scope: true,
  })

  function toggleScope(id: ScopeId) {
    setVisibleScopes((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      if (!Object.values(next).some(Boolean)) return prev
      return next
    })
  }

  const unitLabel = metric === "tco2" ? "tCO2" : "MT"

  // Raw unrounded values + display values per grade
  const gradeRows = Object.entries(consumptionByGrade).map(([grade, legs]) => {
    const factor = metric === "tco2" ? (FACTORS[grade] ?? 3.151) : 1
    const atBerth = (legs.at_berth_eu ?? 0) * factor
    const extraEu = (legs.extra_eu_voyage ?? 0) * factor
    const outside = (legs.outside_scope ?? 0) * factor
    const total =
      (visibleScopes.at_berth_eu ? atBerth : 0) +
      (visibleScopes.extra_eu_voyage ? extraEu : 0) +
      (visibleScopes.outside_scope ? outside : 0)
    return {
      grade,
      "EU Berth (100%)": Number(atBerth.toFixed(2)),
      "Extra-EU (50%)": Number(extraEu.toFixed(2)),
      "Outside (0%)": Number(outside.toFixed(2)),
      rawAtBerth: atBerth,
      rawExtraEu: extraEu,
      rawOutside: outside,
      total: Number(total.toFixed(2)),
      mtAtBerth: legs.at_berth_eu ?? 0,
      mtExtraEu: legs.extra_eu_voyage ?? 0,
      mtOutside: legs.outside_scope ?? 0,
    }
  })

  // Totals across all grades for the Scope Ribbon
  const scopeTotals = {
    at_berth_eu: {
      val: gradeRows.reduce((s, r) => s + r.rawAtBerth, 0),
      mt: gradeRows.reduce((s, r) => s + r.mtAtBerth, 0),
    },
    extra_eu_voyage: {
      val: gradeRows.reduce((s, r) => s + r.rawExtraEu, 0),
      mt: gradeRows.reduce((s, r) => s + r.mtExtraEu, 0),
    },
    outside_scope: {
      val: gradeRows.reduce((s, r) => s + r.rawOutside, 0),
      mt: gradeRows.reduce((s, r) => s + r.mtOutside, 0),
    },
  }

  const grandTotal =
    scopeTotals.at_berth_eu.val +
    scopeTotals.extra_eu_voyage.val +
    scopeTotals.outside_scope.val

  // Compute ribbon segment widths (SVG viewBox 0..1000)
  const ribbonSegments = SCOPES.map((sc) => {
    const rawVal = scopeTotals[sc.id].val
    const mtVal = scopeTotals[sc.id].mt
    const pct = grandTotal > 0 ? (rawVal / grandTotal) * 100 : 0
    return { ...sc, rawVal, mtVal, pct }
  })

  const rawTotalRibbon = ribbonSegments.reduce((s, seg) => s + seg.pct * 10, 0) || 1
  const minVisualPx = 8
  const positionedSegments = ribbonSegments.reduce<
    Array<(typeof ribbonSegments)[number] & { x: number; width: number }>
  >((acc, seg) => {
    const prevEnd = acc.length > 0 ? acc[acc.length - 1].x + acc[acc.length - 1].width : 0
    const rawW = (seg.pct * 10 * 1000) / rawTotalRibbon
    const width = seg.rawVal > 0 ? Math.max(minVisualPx, rawW) : 0
    return [...acc, { ...seg, x: prevEnd, width }]
  }, [])
  const totalVisualWidth = positionedSegments.reduce((s, seg) => s + seg.width, 0) || 1000
  const normalizedSegments = positionedSegments.map((seg) => ({
    ...seg,
    x: (seg.x / totalVisualWidth) * 1000,
    width: (seg.width / totalVisualWidth) * 1000,
  }))

  return (
    <section
      aria-label="CO2 Emissions by Grade and EU ETS Scope"
      className="bg-[var(--vl-surface)] border border-[#D4D6DC] rounded-xl p-5 shadow-[var(--vl-shadow)] space-y-4 aw-reveal-3"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--vl-border)] pb-3.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold text-[#E8531D]">[04]</span>
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--vl-ink)]">
              {metric === "tco2" ? "CO2 Emissions" : "Fuel Consumption"} by Grade &amp; EU ETS Scope (
              {unitLabel})
            </h2>
          </div>
          <p className="text-xs text-[var(--vl-ink-secondary)] mt-0.5">
            Fill density encodes weighting: solid = 100%, hatch = 50%, outline = 0%.
          </p>
        </div>

        {/* tCO2 / Fuel (MT) Segmented Control */}
        <div
          role="group"
          aria-label="Chart metric unit"
          className="inline-flex rounded-lg border border-[#C9CCD4] bg-[var(--vl-surface-muted)] p-0.5 font-mono text-xs"
        >
          <button
            type="button"
            aria-pressed={metric === "tco2"}
            onClick={() => setMetric("tco2")}
            className={`px-3 py-1 rounded-md font-semibold transition-colors min-h-[32px] ${
              metric === "tco2"
                ? "bg-[#0E1729] text-white shadow-2xs"
                : "text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)]"
            }`}
          >
            tCO2
          </button>
          <button
            type="button"
            aria-pressed={metric === "mt"}
            onClick={() => setMetric("mt")}
            className={`px-3 py-1 rounded-md font-semibold transition-colors min-h-[32px] ${
              metric === "mt"
                ? "bg-[#0E1729] text-white shadow-2xs"
                : "text-[var(--vl-ink-secondary)] hover:text-[var(--vl-ink)]"
            }`}
          >
            Fuel (MT)
          </button>
        </div>
      </div>

      {/* SIGNATURE ELEMENT: The Scope Ribbon (Custom SVG) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--vl-ink-secondary)]">
            Voyage Scope Ribbon
          </span>
          {hoveredScope && (
            <span className="font-mono text-xs font-medium text-[var(--vl-ink)] tabular-nums">
              {(() => {
                const seg = normalizedSegments.find((s) => s.id === hoveredScope)
                if (!seg) return null
                return `${seg.short}: ${seg.rawVal.toFixed(2)} ${unitLabel} (${seg.mtVal.toFixed(2)} MT · ${seg.pct.toFixed(1)}%)`
              })()}
            </span>
          )}
        </div>

        <svg
          viewBox="0 0 1000 32"
          className="w-full h-8 overflow-visible vl-ribbon-animate"
          role="img"
          aria-label="Voyage Scope Ribbon showing EU Berth 100%, Extra-EU 50%, and Outside 0% proportions"
        >
          <defs>
            <pattern
              id="vl-ribbon-hatch"
              width="8"
              height="8"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="8" height="8" fill="#EFF6FF" />
              <line x1="0" y1="0" x2="0" y2="8" stroke="#1558B0" strokeWidth="2.5" />
            </pattern>
          </defs>

          {normalizedSegments.map((seg) => {
            if (seg.width <= 0) return null
            const dimmed = hoveredScope !== null && hoveredScope !== seg.id
            const fill =
              seg.fillType === "solid"
                ? "#1558B0"
                : seg.fillType === "hatch"
                  ? "url(#vl-ribbon-hatch)"
                  : "#FFFFFF"
            return (
              <g
                key={seg.id}
                tabIndex={0}
                role="button"
                aria-label={`${seg.label}: ${seg.rawVal.toFixed(2)} ${unitLabel}, ${seg.pct.toFixed(1)}%`}
                onMouseEnter={() => setHoveredScope(seg.id)}
                onMouseLeave={() => setHoveredScope(null)}
                onFocus={() => setHoveredScope(seg.id)}
                onBlur={() => setHoveredScope(null)}
                onClick={() => toggleScope(seg.id)}
                className="cursor-pointer transition-opacity duration-200 focus:outline-none"
                style={{ opacity: dimmed ? 0.35 : 1 }}
              >
                <rect
                  x={seg.x + 1.5}
                  y={2}
                  width={Math.max(4, seg.width - 3)}
                  height={28}
                  rx={3}
                  fill={fill}
                  stroke={seg.strokeColor}
                  strokeWidth={seg.fillType === "outline" ? 1.5 : 1}
                />
              </g>
            )
          })}
        </svg>

        {/* Direct Labels Under Ribbon + Per-Grade Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {normalizedSegments.map((seg) => {
            const active = visibleScopes[seg.id]
            return (
              <button
                key={seg.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleScope(seg.id)}
                onMouseEnter={() => setHoveredScope(seg.id)}
                onMouseLeave={() => setHoveredScope(null)}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] ${
                  active
                    ? "bg-[var(--vl-surface)] border-[var(--vl-border)] text-[var(--vl-ink)]"
                    : "bg-[var(--vl-surface-muted)] border-dashed border-[var(--vl-border)] text-[var(--vl-ink-secondary)] opacity-60"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <svg width="14" height="14" className="shrink-0" aria-hidden="true">
                    <defs>
                      <pattern
                        id={`vl-swatch-${seg.id}`}
                        width="5"
                        height="5"
                        patternTransform="rotate(45 0 0)"
                        patternUnits="userSpaceOnUse"
                      >
                        <rect width="5" height="5" fill="#EFF6FF" />
                        <line x1="0" y1="0" x2="0" y2="5" stroke="#1558B0" strokeWidth="1.8" />
                      </pattern>
                    </defs>
                    <rect
                      x="1"
                      y="1"
                      width="12"
                      height="12"
                      rx="2"
                      fill={
                        seg.fillType === "solid"
                          ? "#1558B0"
                          : seg.fillType === "hatch"
                            ? `url(#vl-swatch-${seg.id})`
                            : "#FFFFFF"
                      }
                      stroke={seg.strokeColor}
                      strokeWidth="1.25"
                    />
                  </svg>
                  <span className="truncate font-medium">{seg.short}</span>
                </span>
                <span className="font-semibold tabular-nums shrink-0">
                  {seg.rawVal.toLocaleString(undefined, { maximumFractionDigits: 2 })} {unitLabel}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Per-Grade Summary Pills + Compact BarChart (fits comfortably inside desktop viewport) */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {gradeRows.map((row) => {
          const share = grandTotal > 0 ? (row.total / grandTotal) * 100 : 0
          return (
            <div
              key={row.grade}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-[#DCDCE0] bg-[var(--vl-surface-muted)] font-mono text-[11px] tabular-nums"
            >
              <span className="font-semibold text-[var(--vl-ink)]">{row.grade}</span>
              <span className="text-[var(--vl-ink-secondary)]">
                {row.total.toLocaleString()} {unitLabel}
              </span>
              <span className="text-[#1558B0] font-semibold">({share.toFixed(1)}%)</span>
            </div>
          )
        })}
      </div>

      <div className="h-[235px] w-full overflow-x-auto">
        <div className="min-w-[360px] h-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={gradeRows} margin={{ top: 22, right: 16, left: 0, bottom: 4 }}>
              <defs>
                <pattern
                  id="vl-bar-hatch"
                  width="8"
                  height="8"
                  patternTransform="rotate(45 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="8" height="8" fill="#EFF6FF" />
                  <line x1="0" y1="0" x2="0" y2="8" stroke="#1558B0" strokeWidth="2.5" />
                </pattern>
              </defs>
              <CartesianGrid strokeDasharray="2 2" stroke="#E4E7EC" vertical={false} />
              <XAxis
                dataKey="grade"
                tick={{ fill: "#0B1F44", fontSize: 12, fontWeight: 600 }}
                axisLine={{ stroke: "#E4E7EC" }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#475467", fontSize: 12 }}
                unit={metric === "tco2" ? " t" : " MT"}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "rgba(21, 88, 176, 0.04)" }}
                content={<LedgerTooltip unitLabel={unitLabel} grandTotal={grandTotal} />}
              />
              {visibleScopes.at_berth_eu && (
                <Bar
                  dataKey="EU Berth (100%)"
                  stackId="scope"
                  fill="#1558B0"
                  stroke="#1558B0"
                  radius={[2, 2, 0, 0]}
                  animationDuration={280}
                />
              )}
              {visibleScopes.extra_eu_voyage && (
                <Bar
                  dataKey="Extra-EU (50%)"
                  stackId="scope"
                  fill="url(#vl-bar-hatch)"
                  stroke="#1558B0"
                  strokeWidth={1}
                  radius={[2, 2, 0, 0]}
                  animationDuration={280}
                />
              )}
              {visibleScopes.outside_scope && (
                <Bar
                  dataKey="Outside (0%)"
                  stackId="scope"
                  fill="#FFFFFF"
                  stroke="#667085"
                  strokeWidth={1.5}
                  radius={[2, 2, 0, 0]}
                  animationDuration={280}
                >
                  <LabelList
                    dataKey="total"
                    position="top"
                    formatter={(val) => `${Number(val ?? 0).toLocaleString()} ${unitLabel}`}
                    style={{ fill: "#0B1F44", fontSize: 11, fontWeight: 600 }}
                  />
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Collapsible Data Table (Auditability & Screen Readers) */}
      <div className="border-t border-[var(--vl-border)] pt-3">
        <button
          type="button"
          aria-expanded={tableOpen}
          onClick={() => setTableOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--vl-ink)] hover:text-[var(--vl-accent)] min-h-[36px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vl-accent)] rounded"
        >
          {tableOpen ? (
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          {tableOpen ? "Hide breakdown table" : "View breakdown table"}
        </button>

        {tableOpen && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[var(--vl-border)] text-[var(--vl-ink-secondary)]">
                  <th className="py-2 pr-4 font-semibold">Fuel Grade</th>
                  <th className="py-2 px-3 font-semibold text-right">EU Berth 100% ({unitLabel})</th>
                  <th className="py-2 px-3 font-semibold text-right">Extra-EU 50% ({unitLabel})</th>
                  <th className="py-2 px-3 font-semibold text-right">Outside 0% ({unitLabel})</th>
                  <th className="py-2 pl-3 font-semibold text-right">Total ({unitLabel})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vl-border)] text-[var(--vl-ink)]">
                {gradeRows.map((row) => (
                  <tr key={row.grade}>
                    <td className="py-2 pr-4 font-semibold">{row.grade}</td>
                    <td className="py-2 px-3 text-right">{row["EU Berth (100%)"].toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">{row["Extra-EU (50%)"].toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">{row["Outside (0%)"].toFixed(2)}</td>
                    <td className="py-2 pl-3 text-right font-semibold">{row.total.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
