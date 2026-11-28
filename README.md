# ⚓ Aplustre · Beyond the Limits

> **EU ETS & MRV Maritime Carbon-Compliance Agent**  
> *Google DeepMind Hackathon Submission — Gemini AI + Deterministic Verification*

<p align="center">
  <img src="https://img.shields.io/badge/Gemini-API-blue?logo=google&logoColor=white" />
  <img src="https://img.shields.io/badge/Google_Cloud_Run-deployed-4285F4?logo=googlecloud&logoColor=white" />
  <img src="https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white" />
  <img src="https://img.shields.io/badge/License-MIT-green" />
</p>

---

## 🌊 What is Aplustre?

**Aplustre** is an AI-powered maritime carbon-compliance auditor that automates the most painful part of EU ETS (Emissions Trading System) & MRV (Monitoring, Reporting, Verification) compliance for shipping operators.

Ships generate a mountain of paper: **Bunker Delivery Notes (BDNs)**, **noon reports**, **fuel logs** — all in inconsistent formats, often scanned, often messy. Aplustre takes these raw documents, extracts structured data via **Gemini Vision AI**, runs them through a certified deterministic compliance engine, flags anomalies, and produces audit-ready reports — in seconds.

### 🏆 Hackathon Context

This project was built for the **Google DeepMind Hackathon**, demonstrating how Gemini's multimodal capabilities (vision, reasoning, natural language) can be combined with rigorous deterministic verification to solve a real-world regulatory compliance problem affecting the global shipping industry.

---

## 🎯 Problem Statement

The global shipping industry emits ~1 billion tonnes of CO₂/year. Under EU ETS regulations (from Jan 2024), ships calling EU ports must:

1. Accurately report fuel consumption & CO₂ emissions per voyage
2. Submit verified MRV reports annually
3. Surrender EU Allowances (EUAs) for their emissions (currently ~€50–70/tonne)

**The gap:** Most shipping operators still do this manually — Excel spreadsheets, PDF printouts, and human cross-checking across dozens of voyage documents. Errors cost thousands in penalties. Smaller operators have no tooling at all.

---

## ✨ Key Features

| Feature | Description |
|---------|-------------|
| 🔍 **Gemini Vision OCR** | Extracts structured data from BDN PDFs/images and noon report scans using `gemini-2.5-flash` multimodal API |
| ⚙️ **Deterministic Compliance Engine** | Python-native EU ETS factor calculations — IMO fuel emission factors, MRV voyage aggregations, EUA cost projections |
| 🚨 **Anomaly Detection** | Flags mismatches between BDN quantities and noon log consumption, missing entries, implausible values |
| 💬 **AI Compliance Chatbot** | Gemini-powered Q&A agent that can explain audit results, cite regulation articles, answer "what-if" scenarios |
| 📊 **Live Dashboard** | Interactive KPI cards, voyage cost charts, CO₂ trend timelines — all updating in real-time |
| 📄 **Audit Reports** | One-click export of verifiable HTML/Markdown compliance reports with job IDs |
| 🔒 **Session Security** | Signed session cookies, CORS controls, file type allowlisting, injection-safe deterministic fallback |
| ☁️ **Cloud-Native** | Deployed on **Google Cloud Run** (Asia South 1), containerised via Docker, zero infrastructure management |

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        FRONTEND (React 19 + Vite)               │
│  LoginPage  │  Dashboard  │  ChatPanel  │  KpiCards  │  Charts  │
└──────────────────────────┬──────────────────────────────────────┘
                           │ REST API (FastAPI)
┌──────────────────────────▼──────────────────────────────────────┐
│                     BACKEND (FastAPI + Python 3.12)              │
│                                                                  │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────────────────┐ │
│  │ extraction  │  │    agent     │  │        chat            │ │
│  │ (Gemini AI) │  │ (Compliance) │  │   (Gemini QA loop)     │ │
│  └──────┬──────┘  └──────┬───────┘  └────────────────────────┘ │
│         │                │                                       │
│  ┌──────▼──────────────▼─────────────────────────────────────┐  │
│  │              Deterministic Engine                          │  │
│  │   factors.py │ voyage.py │ ets.py │ anomaly.py            │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌────────────┐  ┌───────────────┐  ┌────────────────────────┐ │
│  │ Firebase   │  │ Demo Fixtures │  │      Report Gen        │ │
│  │  (optional)│  │  (5 voyages)  │  │  HTML + Markdown       │ │
│  └────────────┘  └───────────────┘  └────────────────────────┘ │
└──────────────────────────┬──────────────────────────────────────┘
                           │
              ┌────────────▼────────────┐
              │   Google Cloud Run      │
              │   asia-south1           │
              │   gemini-2.5-flash      │
              └─────────────────────────┘
```

---

## 🤖 Gemini AI Integration

Aplustre makes deep use of the **Gemini API** across three distinct pipelines:

### 1. Multimodal Document Extraction (`extraction.py`)
```python
# BDN (Bunker Delivery Note) extraction via vision
response = client.models.generate_content(
    model="gemini-2.5-flash",
    contents=[types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"), prompt],
    config=types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=BunkerDelivery,
        thinking_config=types.ThinkingConfig(thinking_budget=0),
        timeout=10_000,
    )
)
```
- Handles scanned BDN PDFs and noon report images
- Returns typed `BunkerDelivery` and `NoonEntry` Pydantic models
- Falls back gracefully to deterministic text parsing when API unavailable

### 2. Compliance Chat Agent (`chat.py` + `agent.py`)
```python
# Gemini-powered audit Q&A with tool-use
response = client.models.generate_content(
    model="gemini-2.5-flash",
    contents=history,
    config=GenerateContentConfig(tools=[compliance_tools], ...)
)
```
- Understands voyage-specific audit context
- Cites EU ETS Regulation 2015/757 articles
- Runs tool calls for live recalculation

### 3. Explanation Engine (`explain.py`)
- Generates human-readable explanations for every anomaly flag
- Suggests corrective actions in plain English

---

## 🗂️ Project Structure

```
aplustre/
├── backend/
│   ├── main.py              # FastAPI app, all API routes
│   ├── extraction.py        # Gemini Vision OCR — BDN & noon reports
│   ├── agent.py             # Compliance agent loop (Gemini tool-use)
│   ├── chat.py              # Gemini QA chatbot
│   ├── explain.py           # Anomaly explanation generator
│   ├── models.py            # Pydantic data models
│   ├── report.py            # HTML & Markdown report renderer
│   ├── firebase_store.py    # Optional Firestore persistence
│   ├── demo_fixtures.py     # 5 pre-recorded voyage scenarios
│   ├── engine/
│   │   ├── factors.py       # IMO emission factors, EUA pricing
│   │   ├── voyage.py        # MRV voyage aggregation
│   │   ├── ets.py           # EU ETS allowance calculations
│   │   └── anomaly.py       # Mismatch & anomaly detection
│   ├── prompts/             # Gemini prompt templates
│   └── tests/               # pytest suite (33 tests, 100% pass)
│
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # Root component, routing
│   │   ├── components/
│   │   │   ├── ChatPanel.tsx          # AI chatbot — ledger aesthetic UI
│   │   │   ├── LoginPage.tsx          # Swiss editorial login
│   │   │   ├── KpiCards.tsx           # Live CO₂ / EUA KPIs
│   │   │   ├── CostChart.tsx          # Voyage cost timeline
│   │   │   ├── LivingChart.tsx        # Animated CO₂ area chart
│   │   │   ├── ReviewTable.tsx        # Anomaly review table
│   │   │   ├── DynamicMaritimeBackground.tsx  # Animated ocean background
│   │   │   ├── SampleVoyageModal.tsx  # Demo voyage selector
│   │   │   └── VerificationSeal.tsx   # Audit verification badge
│   │   └── api.ts           # API client
│   └── package.json
│
├── Dockerfile               # Multi-stage: Node 22 → Python 3.12
├── .dockerignore
├── firebase.json            # Firebase Hosting → Cloud Run rewrite config
└── samples/                 # Sample BDN PDFs & noon reports for demo
```

---

## 🚀 Live Demo

**🌐 Production URL:** https://aplustre-53365528651.asia-south1.run.app

### Try the Demo Voyages

The app ships with **5 pre-recorded voyage scenarios** accessible without uploading any files:

| Sample Set | Description | Key Issue |
|------------|-------------|-----------|
| `set_a_clean` | Clean voyage, all data consistent | None — passes audit ✅ |
| `set_b_mismatch` | BDN vs noon log quantity mismatch | 2.3 tonne discrepancy 🚨 |
| `set_c_messy` | Messy handwritten BDN scan | OCR parsing challenge 🔍 |
| `set_d_injection` | Attempted data injection in CSV | Security rejection 🔒 |
| `set_e_subtle` | Subtle fuel type substitution | Mixed HFO/MGO flagged ⚠️ |

---

## 🛠️ Local Development

### Prerequisites
- Python 3.12+
- Node.js 22+
- A Gemini API key from [Google AI Studio](https://aistudio.google.com)

### Backend Setup
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows
# source .venv/bin/activate   # Linux/macOS

pip install -r requirements.txt

# Create .env
cp .env.example .env
# Edit .env → set GEMINI_API_KEY=your_key_here

uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### Frontend Setup
```bash
cd frontend
npm install
npm run dev        # → http://localhost:5173
```

### Run Tests
```bash
cd backend
pytest -q          # 33 tests, ~48s
ruff check .       # Linting
mypy .             # Type checking
```

---

## ☁️ Deploy to Cloud Run

```bash
# Authenticate
gcloud auth login
gcloud config set project YOUR_PROJECT_ID

# Deploy from source (builds Docker image via Cloud Build)
gcloud run deploy aplustre \
  --source=. \
  --region=asia-south1 \
  --allow-unauthenticated \
  --port=8080 \
  --memory=1Gi \
  --set-env-vars="GEMINI_API_KEY=your_key,FIRESTORE_ENABLED=false"
```

---

## 🔧 Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GEMINI_API_KEY` | ✅ Yes | — | Google AI Studio API key |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model ID |
| `FIRESTORE_ENABLED` | No | `false` | Enable Firestore job persistence |
| `GOOGLE_APPLICATION_CREDENTIALS` | No | — | Path to Firebase service account JSON |
| `ALLOWED_ORIGINS` | No | `localhost` | Comma-separated CORS origins |
| `ENABLE_AGENT_LOOP` | No | `false` | Use agentic Gemini loop (vs deterministic) |

---

## 📊 API Reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/status` | GET | Health check — Gemini & Firebase status |
| `/api/analyze` | POST | Upload BDN/noon/CSV files → full audit |
| `/api/analyze/sample/{set}` | GET | Load pre-recorded demo voyage |
| `/api/chat` | POST | Gemini compliance Q&A |
| `/api/explain/{job_id}` | GET | Generate anomaly explanations |
| `/api/report/{job_id}` | GET | Download HTML audit report |
| `/api/report/{job_id}/md` | GET | Download Markdown audit report |
| `/api/jobs` | GET | List recent audit jobs |
| `/api/auth/session` | POST | Create authenticated session |

---

## 🏛️ EU ETS Compliance Engine

The deterministic engine implements:

- **IMO Reference NCV & CO₂ factors** (MEPC.1/Circ.684, 2023 update)  
  - HFO: 3.1140 t-CO₂/t-fuel  
  - MGO/MDO: 3.2060 t-CO₂/t-fuel  
  - LNG: 2.7500 t-CO₂/t-fuel  
  - Methanol, Ethanol, LPG, H₂, Ammonia supported  

- **MRV Voyage Aggregation** (Regulation EU 2015/757)  
  - Port-to-port distance tracking  
  - Cargo-weighted transport work (tonne-nautical-miles)  
  - Annual emissions roll-up  

- **EU ETS Allowance Cost Projection**  
  - Live EUA price configurable (default €65/tonne)  
  - Phase-in schedule: 40% → 70% → 100% (2024–2026)  
  - Penalty calculation for non-compliance  

---

## 🔐 Security

- Signed session cookies (HMAC-SHA256, `httponly`, `samesite=lax`)
- File type allowlisting: `.pdf`, `.png`, `.jpg`, `.jpeg`, `.csv` only
- 10 MB per-file and 10-file upload limits
- CORS restricted to configured origins
- No secrets in source code — all via environment variables
- SQL injection impossible (no SQL — Pydantic models + Firestore)
- Input sanitisation on all CSV parsing paths

---

## 🧪 Test Coverage

```
backend/tests/
├── test_extraction.py    # OCR pipeline mocks
├── test_engine.py        # Factor calculation assertions
├── test_anomaly.py       # Mismatch detection edge cases
├── test_chat.py          # Chat API contract tests
└── test_main.py          # FastAPI integration tests (33 passing)
```

---

## 🌐 Tech Stack

| Layer | Technology |
|-------|-----------|
| **AI** | Google Gemini 2.5 Flash (vision + text + tool-use) |
| **Backend** | FastAPI 0.115, Python 3.12, Pydantic v2 |
| **Frontend** | React 19, TypeScript 5, Vite 6, Tailwind CSS, Recharts |
| **Infrastructure** | Google Cloud Run, Artifact Registry, Cloud Build |
| **Storage** | Google Cloud Firestore (optional) |
| **Testing** | pytest, ruff, mypy |
| **Containerisation** | Docker (multi-stage, Node 22 + Python 3.12-slim) |

---

## 👥 Team

| Name | Role |
|------|------|
| **Vasanthakumar Narayanaswamy** | Full-stack & AI Engineering |

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

---

## 🙏 Acknowledgements

- **Google DeepMind** — for the Gemini API and hackathon opportunity  
- **IMO** — MEPC emission factor reference data  
- **EU Commission** — Regulation 2015/757 MRV framework documentation  
- **Awwwards** — UI/UX design inspiration  

---

<p align="center">
  Built with ❤️ and ⚓ for cleaner seas · Google DeepMind Hackathon 2026
</p>
