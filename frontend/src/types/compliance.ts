export interface SourceRef {
  source_document: string
  source_location: string
  raw_text_snippet: string
}

export interface ExtractedField<T> {
  value: T
  unit: string | null
  confidence: number
  source: SourceRef
}

export interface BunkerDelivery {
  bdn_no: ExtractedField<string>
  fuel_grade: ExtractedField<"VLSFO" | "HSFO" | "MGO" | "LNG" | "OTHER">
  quantity_mt: ExtractedField<number>
  density_kg_m3?: ExtractedField<number | null> | null
  sulphur_pct?: ExtractedField<number | null> | null
  water_pct_vv?: ExtractedField<number | null> | null
  delivery_date: ExtractedField<string>
  port: ExtractedField<string>
  mfm_id?: ExtractedField<string | null> | null
  seal_marpol?: ExtractedField<string | null> | null
  remarks?: ExtractedField<string | null> | null
  annotations?: ExtractedField<string | null> | null
}

export interface NoonEntry {
  date: string
  status?: string | null
  position_or_port?: string | null
  leg?: "outside" | "extra_eu_in" | "extra_eu_out" | "intra_eu" | "at_berth_eu" | null
  fuel_grade: "VLSFO" | "HSFO" | "MGO" | "LNG" | "OTHER"
  me_mt?: number | null
  ae_mt?: number | null
  boiler_mt?: number | null
  total_mt?: number | null
  received_mt: number
  rob_mt?: number | null
  remarks?: string | null
  source?: SourceRef | null
  confidence: number
}

export interface Anomaly {
  id: string
  type: string
  severity: "info" | "warning" | "critical"
  fuel_grade?: string | null
  date?: string | null
  delta_mt?: number | null
  delta_pct?: number | null
  message: string
  refs: SourceRef[]
}

export interface Assumption {
  name: string
  value: string | number
  unit?: string | null
  source: string
  last_verified: string
  verified: boolean
}

export interface GapSensitivity {
  unreconciled_mt: number
  fuel_grade: string
  gross_tco2: number
  eur_if_50pct_scope: number
  eur_if_100pct_scope: number
}

export interface EngineResult {
  anomalies: Anomaly[]
  emissions_tco2: number
  in_scope_tco2: number
  ets_cost_eur: number
  consumption_by_grade: Record<string, Record<string, number>>
  gap_sensitivity?: GapSensitivity | null
  assumptions: Assumption[]
  fueleu?: Record<string, unknown> | null
}

export interface AgentTraceStep {
  tool_name: string
  inputs: Record<string, unknown>
  outputs: Record<string, unknown>
  duration_ms: number
  fallback_used: boolean
}

export interface ExplanationResult {
  summary: string
  citations: SourceRef[]
  numbers_verified: boolean
  verified_numbers_count: number
  unverified_numbers: string[]
  fallback_used: boolean
  explanation_source: "gemini" | "template_fallback"
}

export interface ComplianceJobResponse {
  job_id: string
  sample_set?: string | null
  demo_cache_used: boolean
  bdns: BunkerDelivery[]
  noon_entries: NoonEntry[]
  extraction_anomalies: Anomaly[]
  engine_result: EngineResult
  agent_trace: AgentTraceStep[]
  explanation: ExplanationResult
  errors: string[]
  input_hashes?: Record<string, string>
  calculated_at?: string
}
