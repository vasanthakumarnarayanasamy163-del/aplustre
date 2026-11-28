# Aplustre — 3-Minute Live Demo Script (`DEMO.md`)

> **Honest Framing:** All sample files are fictional (`SAMPLE DATA`). Output is a draft for operator and verifier review, not a verified emissions report.

1. **0:00 — The Pain:** *"A Chennai ops team, the night before a Rotterdam call. Their bunker supplier's flow meter says 1,000 MT, their ship's soundings say 950 MT, and EU ETS allowances cost ~€70/tCO2."*
2. **0:20 — Load Sample Set B:** Click **Load sample Set B (Hero: 50 MT Gap)**. Watch the intentional step-progress indicator (*Reading BDN... Reading noon report... Running deterministic checks...*).
3. **0:50 — Review & Wow Moment:** In Step 3, show the TanStack Table with provenance links; click **View Findings & Cost** to reveal the red critical anomaly card:
   *"Soundings 950.0 MT vs BDN 1,000.000 MT (VLSFO): -50.0 MT (-5.0%) gap."*
   Click the source link to jump straight to `bdn.pdf` / `noon_report_2026-03-04.pdf`.
4. **1:30 — Cost Panel:** Show the KPI cards (**2,154.79 tCO2** total, **1,100.96 tCO2** in scope, **€77,067.01** ETS cost, **€5,514.25 – €11,028.50** gap exposure) and the Recharts leg-scope bar chart.
5. **2:00 — Trust Panel:** Open Step 5 (**Explanation & Trust Panel**):
   *"Gemini explained this. Code calculated it. Every number is traced."*
   Show the green **number-check badge**, the `UNVERIFIED` placeholder factor labels, and the **Agent Trace** tab.
6. **2:30 — No False Alarm & Close:** Click **Start Over** -> **Load sample Set A (Clean)** to prove **zero false alarms** (`-0.05%` within 2% tolerance). Close with roadmap: verified FuelEU factors, CII, and fleet view.
