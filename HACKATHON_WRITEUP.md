# ⚓ Project Writeup: Aplustre (Google DeepMind Hackathon)

**Project Title:** Aplustre · Beyond the Limits  
**Subtitle:** Autonomous EU ETS & MRV Maritime Carbon-Compliance Auditor powered by Gemini AI  
**Live Demo:** [https://aplustre-53365528651.asia-south1.run.app](https://aplustre-53365528651.asia-south1.run.app)  
**GitHub Repository:** [https://github.com/vasanthakumarnarayanasamy163-del/aplustre](https://github.com/vasanthakumarnarayanasamy163-del/aplustre)  

---

## 💡 Inspiration

Global shipping accounts for nearly **3% of global greenhouse gas emissions** (~1 billion tonnes of CO₂ annually). Starting in 2024, the European Union expanded its **Emissions Trading System (EU ETS)** to cover maritime transport, alongside mandatory **MRV (Monitoring, Reporting, and Verification)** compliance. Under this mandate, shipping companies operating in EU waters must account for every gram of bunker fuel consumed, calculate their exact CO₂ output, and surrender European Union Allowances (EUAs) currently trading around €50–€70 per tonne.

However, the reality on the ground is stark:
- Bunker Delivery Notes (BDNs) are still frequently printed carbon paper, handwritten notes, or scanned multi-generation PDFs.
- Noon reports and daily fuel telemetry logs live in disjointed spreadsheets and proprietary legacy software.
- Chief engineers and compliance officers manually reconcile fuel receipts with onboard consumption logs—a process that takes days per voyage and is fraught with transcription errors, fuel density miscalculations, and fraudulent discrepancies.

We built **Aplustre** to bridge this regulatory and technological chasm: an agentic AI auditor that turns raw maritime documents into verifiable compliance ledgers and auditable EU ETS reports in seconds.

---

## 🛠️ What Aplustre Does

Aplustre is a full-stack, enterprise-grade maritime compliance agent that automates the audit lifecycle end-to-end:

1. **Multimodal Document Extraction (Gemini Vision OCR):**
   Ingests raw, unstructured voyage artifacts—from clean digital PDFs to noisy, tilted smartphone scans of handwritten Bunker Delivery Notes (BDNs) and daily noon reports. Gemini extracts structured fields: fuel grade, density at 15°C, sulfur content, supplied mass, timestamps, and port locations.

2. **Deterministic Mathematical Compliance Engine:**
   AI is extraordinary at perception and reasoning, but regulatory compliance requires zero-hallucination arithmetic. Aplustre routes extracted data into a hard-coded deterministic engine implementing:
   - **IMO MEPC.1/Circ.684** emission factors across Heavy Fuel Oil (HFO), Marine Gas Oil (MGO), LNG, Methanol, and alternative fuels.
   - **EU Regulation 2015/757** transport work and voyage aggregation formulas.
   - **EU ETS phase-in schedules** (40% in 2024, 70% in 2025, 100% in 2026) and financial allowance liability projections.

3. **Autonomous Cross-Verification & Anomaly Detection:**
   Reconciles delivered fuel quantities against engine log consumption figures. When fuel mass differences exceed standard tolerance bands (e.g., 2% threshold), the system automatically flags the variance, identifies the exact voyage leg, and calculates the monetary exposure.

4. **"Margin Notes" AI Compliance Copilot:**
   An interactive ledger chat assistant powered by Gemini that answers auditor questions, explains the regulatory rationale behind flagged anomalies, cites specific EU directive articles, and performs instant "what-if" recalculations (e.g., *“What if we switch to B30 biofuel blend for the Rotterdam leg?”*).

5. **Certified Report Generation:**
   Exports audit-ready reports in both interactive HTML and Markdown formats, complete with unique cryptographic audit job hashes, itemized fuel breakdowns, and compliance verification seals.

---

## ⚙️ How We Built It

Aplustre is engineered with a separation of concerns: **perception via Gemini**, **verification via deterministic code**, and **presentation via a modern, high-precision UI**.

### 1. Artificial Intelligence (Perception & Reasoning)
- **Google Gemini API (`gemini-2.5-flash` / `gemini-3.5-flash-lite`):**
  - High-throughput multimodal vision for unstructured PDF/image parsing.
  - Strict JSON schema enforcement (`response_schema=BunkerDelivery`, `response_schema=NoonEntry`) to ensure type-safe deserialization directly into Python Pydantic models.
  - Zero thinking budget (`thinking_budget=0`) and single-attempt retry policies tuned for sub-second responses.
  - Context-aware compliance Q&A agent equipped with voyage telemetry and regulatory knowledge bases.

### 2. Backend & Compliance Engine
- **FastAPI (Python 3.12):** Asynchronous API orchestrating upload streams, extraction pipelines, audit sessions, and background workers.
- **Deterministic Python Engine:** Pure mathematical functions for CO₂ factors, voyage distance calculations, EUA pricing, and reconciliation logic. No generative AI is used for financial calculations, ensuring 100% auditable reproducibility.
- **Resilient Fallbacks:** Deterministic regex and tabular extractors ensure the platform functions even under offline or restricted connectivity scenarios.

### 3. Frontend & User Experience
- **React 19, TypeScript, and Vite 6:** Fast, reactive single-page application.
- **Tailwind CSS & Shadcn UI:** Built following an editorial Swiss design philosophy inspired by leading Awwwards typography trends:
  - Deep obsidian and maritime slate palettes (`#0E1729`, `#020817`) with signal vermillion accents (`#E8531D`).
  - Animated dynamic maritime backdrop reflecting marine depths.
  - Living real-time Recharts visualizations for CO₂ emissions and EUA liability trajectories.
  - Obsidian-style "Margin Notes" ledger interface with slash commands (`/formula`, `/source`, `/audit`).

### 4. Cloud Infrastructure & DevOps
- **Google Cloud Run (Region: `asia-south1`):** Serverless, autoscaling container deployment.
- **Multi-Stage Docker Architecture:** Node 22 alpine builder for static frontend bundling, layered onto a Python 3.12 slim runtime.
- **Google Artifact Registry & Cloud Build:** Automated container compilation and secure artifact hosting.

---

## 🧗 Challenges We Ran Into

- **Noisy Scans & Handwritten BDNs:** Bunker delivery notes signed on ship decks frequently suffer from skew, glare, creases, and handwriting. We leveraged Gemini's multimodal capabilities combined with targeted visual prompt engineering (requesting boundary extraction and specific confidence fields) to achieve robust field resolution.
- **Separation of Perception from Arithmetic:** LLMs can occasionally make subtle arithmetic slips when multiplying high-precision floating numbers (e.g., $1,248.50 \text{ MT} \times 3.1140 \text{ t-CO}_2/\text{t-fuel}$). We instituted an architectural rule: Gemini is strictly responsible for document parsing and explanatory prose; all calculations are executed by the deterministic engine.
- **Latency Optimization:** Document extraction pipelines can easily become sluggish if unoptimized. By tuning Gemini's thinking configuration, resizing oversized scan payloads, implementing text-first extraction paths for digital PDFs, and removing blocking ADC metadata lookups on non-GCP hosts, we brought audit response times down dramatically.

---

## 🏆 Accomplishments That We're Proud Of

- **Fully Live & Functional:** Deployed live on Google Cloud Run with 100% traffic serving and an automated health-checked container.
- **Pre-Packaged Demo Voyages:** Includes 5 comprehensive real-world sample sets (`set_a_clean` through `set_e_subtle`) so hackathon evaluators can test clean audits, bunker discrepancies, noisy handwriting, prompt injection defenses, and subtle fuel substitution anomalies with a single click.
- **Production-Ready Code Quality:** Over 33 automated pytest test cases passing, zero Ruff linting errors, clean Mypy type validation, and full end-to-end type safety across the TypeScript frontend.

---

## 🎓 What We Learned

- **Multimodal LLMs as Universal Document Parsers:** Gemini’s native ability to parse visual tables, stamps, and handwritten signatures in one pass renders traditional OCR pipelines (Tesseract + heuristic layout parsers) obsolete.
- **The Power of Hybrid Architectures:** Combining generative AI for unstructured input ingestion with deterministic code for regulatory rules provides the ultimate balance between user flexibility and mathematical certainty.

---

## 🚀 What's Next for Aplustre

1. **FuelEU Maritime Integration:** Incorporating Well-to-Wake (WtW) greenhouse gas intensity targets and compliance deficit pooling starting in 2025.
2. **Direct AIS Satellite Telemetry Ingestion:** Cross-referencing noon report coordinates against real-time automatic identification system (AIS) satellite vessel tracks.
3. **Automated Verifier Submissions:** Direct export to THETIS-MRV (the European Maritime Safety Agency database) via standardized XML/API interfaces.
