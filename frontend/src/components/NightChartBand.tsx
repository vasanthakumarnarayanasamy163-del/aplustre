import { useEffect, useState, type ReactNode } from "react"

export interface NightChartPort {
  name: string
  /** Normalized 0..1 position along the route curve */
  t: number
  /** Label offset relative to marker */
  dy?: number
  dx?: number
  mobileVisible?: boolean
}

interface NightChartBandProps {
  origin?: string
  destination?: string
  ports?: NightChartPort[]
  variant?: "light" | "dark"
  children?: ReactNode
}

const DEFAULT_PORTS: NightChartPort[] = [
  { name: "CHENNAI", t: 0.08, dy: 20, dx: 0, mobileVisible: true },
  { name: "COLOMBO", t: 0.34, dy: -14, dx: 0, mobileVisible: false },
  { name: "SUEZ", t: 0.65, dy: -14, dx: 0, mobileVisible: false },
  { name: "ROTTERDAM", t: 0.94, dy: 20, dx: -16, mobileVisible: true },
]

// Cubic Bezier route across right/upper-middle chart area: P0 -> P1 -> P2 -> P3
const P0 = { x: 640, y: 242 }
const P1 = { x: 840, y: 120 }
const P2 = { x: 1120, y: 185 }
const P3 = { x: 1365, y: 78 }

function evalCubicBezier(t: number): { x: number; y: number } {
  const u = 1 - t
  const tt = t * t
  const uu = u * u
  const uuu = uu * u
  const ttt = tt * t
  return {
    x: uuu * P0.x + 3 * uu * t * P1.x + 3 * u * tt * P2.x + ttt * P3.x,
    y: uuu * P0.y + 3 * uu * t * P1.y + 3 * u * tt * P2.y + ttt * P3.y,
  }
}

// 16 organic bathymetric contour curves biased toward right & bottom of the 1440x320 band
const BATHYMETRIC_CONTOURS: { d: string; index?: boolean }[] = [
  { d: "M 540 325 C 620 278 730 296 835 256 C 950 212 1060 240 1190 198 C 1295 164 1375 182 1455 150" },
  { d: "M 595 325 C 675 288 765 304 865 268 C 975 228 1085 252 1215 212 C 1310 182 1385 198 1455 168" },
  { d: "M 650 325 C 725 298 810 310 905 278 C 1010 242 1118 262 1240 226 C 1330 200 1395 212 1455 186" },
  { d: "M 710 325 C 785 304 855 316 945 288 C 1045 256 1152 274 1268 240 C 1348 216 1405 228 1455 204" },
  { d: "M 490 325 C 585 262 705 284 820 236 C 945 184 1060 218 1195 168 C 1300 130 1380 152 1455 116", index: true },
  { d: "M 770 325 C 840 308 908 318 992 294 C 1088 266 1185 282 1296 254 C 1368 235 1418 244 1455 224" },
  { d: "M 835 325 C 900 310 964 320 1042 300 C 1132 276 1222 290 1326 266 C 1388 252 1426 258 1455 242" },
  { d: "M 760 20 C 835 66 935 44 1030 88 C 1125 132 1210 96 1315 128 C 1382 148 1422 132 1455 112" },
  { d: "M 825 10 C 892 52 982 34 1070 72 C 1158 110 1238 82 1336 110 C 1394 126 1428 114 1455 96" },
  { d: "M 895 2 C 955 38 1035 24 1115 56 C 1195 88 1268 68 1358 92 C 1406 105 1434 96 1455 80", index: true },
  { d: "M 965 -6 C 1018 24 1088 14 1160 40 C 1232 66 1298 52 1380 72 C 1418 82 1440 76 1455 64" },
  { d: "M 1035 -10 C 1082 14 1142 6 1205 26 C 1268 46 1328 38 1400 54 C 1428 60 1444 56 1455 48" },
  { d: "M 920 325 C 982 314 1038 322 1105 306 C 1185 286 1262 298 1358 278 C 1408 268 1436 272 1455 260" },
  { d: "M 1010 325 C 1068 318 1122 322 1182 310 C 1252 296 1318 304 1396 290 C 1428 284 1444 286 1455 278" },
  { d: "M 695 208 C 775 186 850 202 930 176 C 1020 148 1105 170 1205 142 C 1298 116 1378 134 1455 102", index: true },
]

// 48px graticule coordinates in 1440x320
const VERTICAL_GRATICULE = Array.from({ length: 30 }, (_, i) => i * 48)
const HORIZONTAL_GRATICULE = Array.from({ length: 7 }, (_, i) => i * 48)
const BOTTOM_TICKS = Array.from({ length: 120 }, (_, i) => i * 12)

const SESSION_ANIM_KEY = "aplustre_night_chart_animated"

export function NightChartBand({
  origin,
  destination,
  ports = DEFAULT_PORTS,
  variant = "light",
  children,
}: NightChartBandProps) {
  const [shouldAnimate] = useState<boolean>(() => {
    if (typeof window === "undefined") return false
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false
    if (sessionStorage.getItem(SESSION_ANIM_KEY) === "1") return false
    return true
  })

  useEffect(() => {
    if (shouldAnimate) {
      sessionStorage.setItem(SESSION_ANIM_KEY, "1")
    }
  }, [shouldAnimate])

  const resolvedPorts = ports.map((p, idx) => {
    if (idx === 0 && origin) return { ...p, name: origin.toUpperCase() }
    if (idx === ports.length - 1 && destination) return { ...p, name: destination.toUpperCase() }
    return p
  })

  const routePath = `M ${P0.x} ${P0.y} C ${P1.x} ${P1.y}, ${P2.x} ${P2.y}, ${P3.x} ${P3.y}`
  const projectedPath = `M ${P3.x} ${P3.y} Q 1405 58 1440 44`

  return (
    <section
      className={`night-chart ${variant === "dark" ? "night-chart--dark" : ""}`}
      aria-label="Maritime compliance chart header"
    >
      <svg
        className={`chart-art ${shouldAnimate ? "night-chart--animate" : ""}`}
        viewBox="0 0 1440 320"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          {/* Horizontal fade mask so graticule & contours dissolve under left H1/subtitle zone */}
          <linearGradient id="nc-left-fade" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0" />
            <stop offset="32%" stopColor="#000000" stopOpacity="0.12" />
            <stop offset="56%" stopColor="#000000" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#000000" stopOpacity="1" />
          </linearGradient>
          <mask id="nc-clear-zone">
            <rect x="0" y="0" width="1440" height="320" fill="url(#nc-left-fade)" />
          </mask>
        </defs>

        {/* Layer 3: 48px Graticule (major every 5th = 240px) */}
        <g mask="url(#nc-clear-zone)">
          {VERTICAL_GRATICULE.map((x, idx) => (
            <line
              key={`vx-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={320}
              stroke="#FFFFFF"
              strokeOpacity={idx % 5 === 0 ? 0.08 : 0.05}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {HORIZONTAL_GRATICULE.map((y, idx) => (
            <line
              key={`hy-${y}`}
              x1={0}
              y1={y}
              x2={1440}
              y2={y}
              stroke="#FFFFFF"
              strokeOpacity={idx % 5 === 0 ? 0.08 : 0.05}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>

        {/* Layer 2: Bathymetric Contours (#5B9BD5 at 14-20%, index every 5th at 26%) */}
        <g
          mask="url(#nc-clear-zone)"
          fill="none"
          className={shouldAnimate ? "nc-contours-in" : undefined}
        >
          {BATHYMETRIC_CONTOURS.map((c, idx) => (
            <path
              key={`contour-${idx}`}
              d={c.d}
              stroke="rgb(var(--band-contour))"
              strokeOpacity={c.index ? 0.26 : idx % 2 === 0 ? 0.18 : 0.14}
              strokeWidth={c.index ? 1.25 : 1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>

        {/* Layer 6a: Faint Compass-Rose Outline (Top-Right, hidden on mobile) */}
        <g
          className="nc-compass-rose"
          transform="translate(1352, 62)"
          stroke="#FFFFFF"
          strokeOpacity={0.1}
          strokeWidth={1}
          fill="none"
        >
          <circle cx="0" cy="0" r="46" vectorEffect="non-scaling-stroke" />
          <circle cx="0" cy="0" r="34" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="-58" x2="0" y2="58" vectorEffect="non-scaling-stroke" />
          <line x1="-58" y1="0" x2="58" y2="0" vectorEffect="non-scaling-stroke" />
          <line x1="-40" y1="-40" x2="40" y2="40" vectorEffect="non-scaling-stroke" />
          <line x1="-40" y1="40" x2="40" y2="-40" vectorEffect="non-scaling-stroke" />
        </g>

        {/* Layer 4: Voyage Route Arc (#7FD1C7 active + dashed projected) */}
        <path
          d={projectedPath}
          fill="none"
          stroke="var(--band-route)"
          strokeOpacity={0.65}
          strokeWidth={1.5}
          strokeDasharray="4 6"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={routePath}
          fill="none"
          stroke="var(--band-route)"
          strokeOpacity={0.9}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          className={shouldAnimate ? "nc-route-draw" : undefined}
          pathLength={1000}
        />

        {/* Layer 5: Port Markers (6px ring + 2px dot + 11px tracked caps) */}
        {resolvedPorts.map((port, idx) => {
          const pt = evalCubicBezier(port.t)
          const delayMs = Math.round(port.t * 820)
          return (
            <g
              key={port.name}
              transform={`translate(${pt.x}, ${pt.y})`}
              className={`${port.mobileVisible ? "" : "nc-port-desktop-only"} ${
                shouldAnimate ? "nc-port-fade" : ""
              }`}
              style={shouldAnimate ? { animationDelay: `${delayMs}ms` } : undefined}
            >
              <circle
                cx="0"
                cy="0"
                r="6"
                fill="var(--band-bg)"
                stroke="#FFFFFF"
                strokeWidth={1.25}
                vectorEffect="non-scaling-stroke"
              />
              <circle cx="0" cy="0" r="2" fill="#FFFFFF" />
              <text
                x={port.dx ?? 0}
                y={port.dy ?? 18}
                textAnchor={idx === resolvedPorts.length - 1 ? "end" : "middle"}
                fill="var(--band-text-muted)"
                fontSize="11"
                fontWeight="600"
                letterSpacing="1.6"
                style={{ fontFamily: "var(--font-sans)" }}
              >
                {port.name}
              </text>
            </g>
          )
        })}

        {/* Layer 6b: Bottom Edge Hairline + Chart Border Tick Marks (12px minor / 60px major) */}
        <line
          x1="0"
          y1="308"
          x2="1440"
          y2="308"
          stroke="#FFFFFF"
          strokeOpacity={0.14}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        <g stroke="#FFFFFF" strokeOpacity={0.12} strokeWidth={1}>
          {BOTTOM_TICKS.map((x, idx) => (
            <line
              key={`tick-${x}`}
              x1={x}
              y1={308}
              x2={x}
              y2={idx % 5 === 0 ? 319 : 314}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
      </svg>

      {/* Foreground Band Content (Stepper, Title, Context Chips) */}
      <div className="relative z-10 max-w-[1200px] mx-auto px-6 sm:px-8 pt-6 pb-20">
        {children}
      </div>
    </section>
  )
}
