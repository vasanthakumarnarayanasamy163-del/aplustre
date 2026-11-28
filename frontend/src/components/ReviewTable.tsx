import { useMemo } from "react"
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { BunkerDelivery, SourceRef } from "@/types/compliance"

interface ReviewRow {
  id: string
  bdnIndex: number
  field: string
  fuelGrade: string
  value: string
  unit: string
  confidence: number
  source: SourceRef
  editable: boolean
}

interface ReviewTableProps {
  bdns: BunkerDelivery[]
  activeSource?: SourceRef | null
  onSelectSource: (ref: SourceRef) => void
  onUpdateQuantity: (bdnIndex: number, newQty: number) => void
}

export function ReviewTable({
  bdns,
  activeSource,
  onSelectSource,
  onUpdateQuantity,
}: ReviewTableProps) {
  const rows = useMemo<ReviewRow[]>(() => {
    const out: ReviewRow[] = []
    bdns.forEach((b, idx) => {
      out.push({
        id: `bdn-${idx}-qty`,
        bdnIndex: idx,
        field: `${b.bdn_no.value} · Quantity`,
        fuelGrade: b.fuel_grade.value,
        value: String(b.quantity_mt.value),
        unit: b.quantity_mt.unit ?? "MT",
        confidence: b.quantity_mt.confidence,
        source: b.quantity_mt.source,
        editable: true,
      })
      if (b.density_kg_m3?.value != null) {
        out.push({
          id: `bdn-${idx}-density`,
          bdnIndex: idx,
          field: `${b.bdn_no.value} · Density`,
          fuelGrade: b.fuel_grade.value,
          value: String(b.density_kg_m3.value),
          unit: b.density_kg_m3.unit ?? "kg/m3",
          confidence: b.density_kg_m3.confidence,
          source: b.density_kg_m3.source,
          editable: false,
        })
      }
      if (b.sulphur_pct?.value != null) {
        out.push({
          id: `bdn-${idx}-sulphur`,
          bdnIndex: idx,
          field: `${b.bdn_no.value} · Sulphur`,
          fuelGrade: b.fuel_grade.value,
          value: String(b.sulphur_pct.value),
          unit: b.sulphur_pct.unit ?? "% m/m",
          confidence: b.sulphur_pct.confidence,
          source: b.sulphur_pct.source,
          editable: false,
        })
      }
    })
    return out
  }, [bdns])

  const columns = useMemo<ColumnDef<ReviewRow>[]>(
    () => [
      {
        accessorKey: "field",
        header: "Extracted Field",
        cell: ({ row }) => (
          <span className="font-medium text-[#0F2942] whitespace-normal break-words text-sm">
            {row.original.field}
          </span>
        ),
      },
      {
        accessorKey: "fuelGrade",
        header: "Grade",
        cell: ({ row }) => (
          <span className="inline-block font-mono text-[11px] font-semibold px-2 py-0.5 rounded border border-[#D4D6DC] bg-[#F8F7F4] text-[#0E1729]">
            {row.original.fuelGrade}
          </span>
        ),
      },
      {
        accessorKey: "value",
        header: "Value",
        cell: ({ row }) =>
          row.original.editable ? (
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                step="0.01"
                aria-label={`Edit ${row.original.field}`}
                className="w-24 h-8 font-mono tabular-nums border-[#C9CCD4] text-[#0E1729] focus-visible:ring-[#0E1729]"
                defaultValue={row.original.value}
                onBlur={(e) => {
                  const parsed = parseFloat(e.target.value)
                  if (!Number.isNaN(parsed) && parsed >= 0) {
                    onUpdateQuantity(row.original.bdnIndex, parsed)
                  }
                }}
              />
              <span className="font-mono text-xs text-[#667085]">{row.original.unit}</span>
            </div>
          ) : (
            <span className="font-mono tabular-nums text-sm text-[#0E1729]">
              {row.original.value}{" "}
              <span className="text-xs text-[#667085]">{row.original.unit}</span>
            </span>
          ),
      },
      {
        accessorKey: "confidence",
        header: "Conf.",
        cell: ({ row }) => {
          const isCsv = row.original.source.source_document.toLowerCase().endsWith(".csv")
          if (isCsv) {
            return (
              <span className="inline-block font-mono text-[11px] px-2 py-0.5 rounded border border-[#D4D6DC] bg-[#F8F7F4] text-[#4E5969] whitespace-nowrap">
                CSV
              </span>
            )
          }
          const c = row.original.confidence
          const low = c < 0.85
          return (
            <span
              className={`inline-block font-mono tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                low
                  ? "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]"
                  : "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
              }`}
            >
              {(c * 100).toFixed(0)}%
            </span>
          )
        },
      },
      {
        id: "source",
        header: "Provenance",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => onSelectSource(row.original.source)}
            className="inline-flex items-center gap-1.5 font-mono text-xs text-[#1558B0] hover:text-[#0E1729] hover:underline text-left whitespace-nowrap transition-colors"
          >
            <span className="truncate max-w-[230px]">
              {row.original.source.source_document} · {row.original.source.source_location}
            </span>
            <span aria-hidden="true">↗</span>
          </button>
        ),
      },
    ],
    [onSelectSource, onUpdateQuantity],
  )

  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <div className="rounded-xl border border-[#D4D6DC] bg-white overflow-x-auto shadow-[0_1px_2px_rgba(14,23,41,0.04)]">
      <Table className="w-full table-auto">
        <TableHeader className="bg-[#F8F7F4] border-b border-[#DCDCE0]">
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id} className="hover:bg-[#F8F7F4]">
              {hg.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className="font-mono text-[10px] uppercase tracking-[0.08em] font-semibold text-[#4E5969] h-9"
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => {
            const lowConf = row.original.confidence < 0.85
            const isSelected =
              activeSource?.source_document === row.original.source.source_document &&
              activeSource?.source_location === row.original.source.source_location
            return (
              <TableRow
                key={row.id}
                className={
                  isSelected
                    ? "bg-[#EEF4FC]/70 hover:bg-[#EEF4FC] border-b border-[#B7D4F2] transition-colors"
                    : lowConf
                      ? "bg-[#FFFBEB] hover:bg-[#FEF3C7] border-b border-[#DCDCE0] transition-colors"
                      : "hover:bg-[#F8F7F4] border-b border-[#DCDCE0] transition-colors"
                }
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className="py-2.5 align-middle">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
