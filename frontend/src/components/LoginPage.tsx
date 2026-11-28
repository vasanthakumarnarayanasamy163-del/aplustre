import { useState, type FormEvent } from "react"
import { ArrowUpRight, Lock, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface LoginPageProps {
  onLogin: (operatorName: string, email: string) => void
}

const PILLARS = [
  {
    idx: "01",
    label: "DETERMINISTIC ENGINE",
    detail: "Zero LLM arithmetic — emission factors, phase-in & ROB continuity execute in Python.",
  },
  {
    idx: "02",
    label: "MULTIMODAL OCR & PROVENANCE",
    detail: "BDNs, tank soundings & CSV fuel logs parsed with per-cell source line citations.",
  },
  {
    idx: "03",
    label: "VERIFIER-READY LEDGER",
    detail: "Scope-weighted tCO2 breakdown, SHA-256 input manifests & instant draft reports.",
  },
]

export function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function completeLogin(displayName: string, userEmail: string) {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail, name: displayName, provider: "email" }),
      })
      if (!res.ok) {
        const msg = await res.text()
        throw new Error(msg || "Sign-in failed")
      }
      onLogin(displayName, userEmail)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in")
    } finally {
      setLoading(false)
    }
  }

  function handleEmailSubmit(e: FormEvent) {
    e.preventDefault()
    if (!email.trim() || !password.trim()) {
      setError("Please enter your email and password.")
      return
    }
    const namePart = email.split("@")[0]?.replace(/[._-]/g, " ") || "Operator"
    const displayName = namePart
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
    void completeLogin(displayName, email.trim())
  }

  return (
    <div className="min-h-screen aw-editorial-grid text-[#0E1729] flex flex-col justify-between font-sans relative">
      {/* Editorial Top Hairline Bar */}
      <header className="relative z-10 border-b border-[#DCDCE0] bg-[#F3F2EE]/90 backdrop-blur-sm">
        <div className="max-w-[1280px] mx-auto px-6 sm:px-10 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-md bg-[#0E1729] flex items-center justify-center">
              <div className="grid grid-cols-2 gap-0.5 w-3 h-3">
                <span className="bg-white rounded-[1px]" />
                <span className="bg-[#E8531D] rounded-[1px]" />
                <span className="bg-white/60 rounded-[1px]" />
                <span className="bg-[#2EC4A6] rounded-[1px]" />
              </div>
            </div>
            <span
              style={{ fontFamily: "var(--font-heading)" }}
              className="text-base font-bold tracking-[-0.03em] text-[#0E1729]"
            >
              Aplustre
            </span>
            <span className="hidden sm:inline-block h-3.5 w-px bg-[#C9CCD4]" />
            <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-[0.1em] text-[#4E5969]">
              Maritime Carbon Ledger
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] text-[#4E5969]">
            <span className="hidden md:inline">EU ETS · DIR 2003/87/EC</span>
            <span className="px-2 py-0.5 border border-[#C9CCD4] bg-white text-[#0E1729] rounded text-[10px] font-semibold uppercase tracking-wider">
              v2026.1
            </span>
          </div>
        </div>
      </header>

      {/* Main Split Editorial Grid */}
      <main className="relative z-10 flex-1 flex items-center px-6 sm:px-10 py-10">
        <div className="max-w-[1280px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left: Oversized Display Statement & Swiss Specification Table */}
          <div className="lg:col-span-7 space-y-8 aw-reveal-1">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#4E5969]">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#E8531D]" />
                <span>[00] · EU ETS &amp; MRV Compliance Workbench</span>
              </div>

              <h1
                style={{ fontFamily: "var(--font-heading)" }}
                className="text-[48px] sm:text-[68px] lg:text-[76px] leading-[0.94] font-extrabold tracking-[-0.045em] text-[#0E1729]"
              >
                APLUSTRE
                <span
                  style={{ fontFamily: "var(--font-serif-editorial)" }}
                  className="block font-normal italic text-[32px] sm:text-[42px] tracking-[-0.02em] text-[#4E5969] mt-2"
                >
                  Beyond the Limits of Voyage Reconciliation.
                </span>
              </h1>

              <p className="text-base text-[#4E5969] max-w-xl leading-relaxed pt-1">
                Auditable bunker delivery verification, daily tank ROB continuity, and
                scope-weighted EU ETS allowance estimation for vessels calling at EU ports.
              </p>
            </div>

            {/* Hairline Specification Table */}
            <div className="border-t border-[#C9CCD4] divide-y divide-[#DCDCE0]">
              {PILLARS.map((item) => (
                <div
                  key={item.idx}
                  className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-4 items-baseline"
                >
                  <div className="sm:col-span-5 flex items-center gap-2.5 font-mono text-[11px] font-semibold tracking-[0.06em] text-[#0E1729]">
                    <span className="text-[#E8531D]">[{item.idx}]</span>
                    <span>{item.label}</span>
                  </div>
                  <div className="sm:col-span-7 text-xs text-[#4E5969] leading-relaxed">
                    {item.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Sharp Architectural Sign-In Ledger Surface */}
          <section
            aria-label="Operator authentication"
            className="lg:col-span-5 bg-white border border-[#C9CCD4] rounded-xl shadow-[0_14px_38px_-16px_rgba(14,23,41,0.16)] overflow-hidden aw-reveal-2"
          >
            <div className="px-6 py-4 border-b border-[#DCDCE0] bg-[#F8F7F4] flex items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#4E5969]">
                  ACCESS // OPERATOR PORTAL
                </div>
                <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#0E1729] mt-0.5">
                  Sign in to workspace
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-1 rounded border border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E]" />
                Ready
              </span>
            </div>

            <div className="p-6 space-y-5">
              <p className="text-xs text-[#4E5969] leading-relaxed">
                Authenticate with your fleet operator credentials to access voyage reconciliation and EU ETS reporting.
              </p>

              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[#4E5969]"
                  >
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail
                      className="absolute left-3 top-3 h-4 w-4 text-[#667085]"
                      strokeWidth={1.5}
                    />
                    <Input
                      id="login-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-10 pl-9 rounded-lg border-[#C9CCD4] focus-visible:ring-[#0E1729]"
                      placeholder="ops@fleet.com"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block font-mono text-[10px] uppercase tracking-[0.08em] text-[#4E5969]"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock
                      className="absolute left-3 top-3 h-4 w-4 text-[#667085]"
                      strokeWidth={1.5}
                    />
                    <Input
                      id="login-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-10 pl-9 rounded-lg border-[#C9CCD4] focus-visible:ring-[#0E1729]"
                      placeholder="Password"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#B91C1C]">
                    {error}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={loading}
                  className="group w-full bg-[#0E1729] hover:bg-[#192844] text-white rounded-lg h-11 font-semibold tracking-[-0.01em] transition-all"
                >
                  {loading ? "Signing in..." : "Enter Workspace"}
                  <ArrowUpRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Button>
              </form>
            </div>
          </section>
        </div>
      </main>

      {/* Editorial Footer */}
      <footer className="relative z-10 border-t border-[#DCDCE0] bg-[#F3F2EE]/80">
        <div className="max-w-[1280px] mx-auto px-6 sm:px-10 py-3.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#4E5969]">
          <span>APLUSTRE · BEYOND THE LIMITS</span>
          <span>51°55&apos;N 004°28&apos;E · DRAFT AUDIT TOOLING FOR OPERATOR &amp; VERIFIER REVIEW</span>
        </div>
      </footer>
    </div>
  )
}
