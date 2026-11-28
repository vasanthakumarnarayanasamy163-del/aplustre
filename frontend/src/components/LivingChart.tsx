import { useEffect, useRef, useState } from "react"

export type LivingChartVariant = "night" | "paper"
export type LivingChartVerdict = "neutral" | "clean" | "warning" | "alert"

export interface LivingChartPort {
  name: string
  /** Normalized 0..1 position along route */
  t: number
}

export interface LivingChartProps {
  variant?: LivingChartVariant
  intensity?: number
  speed?: number
  progress?: number
  dashed?: boolean
  verdict?: LivingChartVerdict
  interactive?: boolean
  ports?: LivingChartPort[]
}

const DEFAULT_PORTS: LivingChartPort[] = [
  { name: "CHENNAI", t: 0.08 },
  { name: "COLOMBO", t: 0.34 },
  { name: "SUEZ", t: 0.65 },
  { name: "ROTTERDAM", t: 0.94 },
]

// Route control points in normalized [0..1.77, 0..1] chart space (right-biased)
const ROUTE_CTRL = [
  { x: 0.56, y: 0.24 },
  { x: 0.78, y: 0.58 },
  { x: 1.08, y: 0.44 },
  { x: 1.38, y: 0.76 },
]

function evalBezier(t: number): [number, number] {
  const u = 1 - t
  const tt = t * t
  const uu = u * u
  const p0 = ROUTE_CTRL[0]
  const p1 = ROUTE_CTRL[1]
  const p2 = ROUTE_CTRL[2]
  const p3 = ROUTE_CTRL[3]
  const x =
    uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x
  const y =
    uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
  return [x, y]
}

// Precompute 12 polyline segments (48 floats) for uniform uPath[12]
const ROUTE_SEGMENTS = new Float32Array(12 * 4)
for (let i = 0; i < 12; i++) {
  const [x0, y0] = evalBezier(i / 12)
  const [x1, y1] = evalBezier((i + 1) / 12)
  ROUTE_SEGMENTS[i * 4 + 0] = x0
  ROUTE_SEGMENTS[i * 4 + 1] = y0
  ROUTE_SEGMENTS[i * 4 + 2] = x1
  ROUTE_SEGMENTS[i * 4 + 3] = y1
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2  uRes;
uniform float uTime;
uniform float uScroll;
uniform vec2  uPointer;
uniform float uPointerStrength;
uniform float uIntensity;
uniform float uProgress;
uniform float uDashed;
uniform vec3  uBg;
uniform vec3  uInk;
uniform vec3  uAccent;
uniform vec3  uVerdictCol;
uniform float uVerdictMix;
uniform vec4  uPath[12];

out vec4 outColor;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float heightField(vec2 p) {
  float t = uTime * 0.016;
  vec2 q = vec2(snoise(p + t), snoise(p + vec2(5.2, 1.3) - t));
  return snoise(p + 1.55 * q) * 0.5 + 0.5;
}

vec2 distToSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return vec2(length(pa - ba * h), h);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes.y;
  float aspect = uRes.x / uRes.y;

  // Scroll parallax (10% of scroll)
  vec2 fieldUv = uv + vec2(0.0, -uScroll * 0.10);

  // Route SDF + progress tracking
  float minD = 10.0;
  float routeParam = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 segStart = uPath[i].xy;
    vec2 segEnd   = uPath[i].zw;
    vec2 res = distToSegment(uv, segStart, segEnd);
    if (res.x < minD) {
      minD = res.x;
      routeParam = (float(i) + res.y) / 12.0;
    }
  }

  // Domain-warped bathymetric height field
  float h = heightField(fieldUv * 1.45);

  // Water displacement: bend contours outward around the active wake
  float wakeActive = step(routeParam, uProgress);
  float wakeDist = minD / 0.11;
  h += wakeActive * 0.075 * exp(-wakeDist * wakeDist * 2.4) * sin(minD * 55.0 - uTime * 1.1);

  // Cursor wake displacement (radius ~120px, smooth decay)
  float pd = distance(uv, uPointer);
  h += -0.08 * uPointerStrength * exp(-pd * pd * 34.0);

  // Resolution-independent crisp iso-lines (20 contours, every 5th is index)
  float x = h * 20.0;
  float line = 1.0 - min(abs(fract(x - 0.5) - 0.5) / max(fwidth(x), 0.0001), 1.0);
  float idx  = 1.0 - min(abs(fract(x / 5.0 - 0.5) - 0.5) / max(fwidth(x / 5.0), 0.0001), 1.0);

  // Quiet-zone mask: keep central editorial ledger serene so contours frame outer edges
  vec2 normScreen = gl_FragCoord.xy / uRes;
  float edgeX = smoothstep(0.32, 0.96, abs(normScreen.x - 0.5) * 2.0);
  float edgeY = smoothstep(0.38, 0.98, abs(normScreen.y - 0.5) * 2.0);
  float zoneMask = mix(0.10, 0.85, clamp(max(edgeX, edgeY), 0.0, 1.0));

  vec3 col = uBg;
  float contourAlpha = (line * 0.14 + idx * 0.20) * uIntensity * zoneMask;
  col = mix(col, uInk, clamp(contourAlpha, 0.0, 0.48));

  // Route & Wake rendering (attenuated inside quiet content zone on light paper)
  vec3 routeColor = mix(uAccent, uVerdictCol, uVerdictMix);
  float routePresence = mix(0.28, 0.88, zoneMask);
  if (routeParam <= uProgress) {
    float dashPattern = 1.0;
    if (uDashed > 0.5) {
      dashPattern = step(0.42, fract(routeParam * 26.0));
    }
    // Tail taper
    float tail = mix(0.45, 1.0, smoothstep(0.0, uProgress, routeParam));
    float stroke = smoothstep(0.0028, 0.0009, minD) * dashPattern * tail;
    col = mix(col, routeColor, stroke * routePresence * uIntensity);

    // Subtle soft wake halo
    float wakeHalo = smoothstep(0.010, 0.002, minD) * dashPattern * 0.09 * uIntensity * zoneMask;
    col = mix(col, routeColor, wakeHalo);
  }

  // Vessel head marker at uProgress
  int segIdx = clamp(int(floor(uProgress * 12.0)), 0, 11);
  float segFrac = fract(uProgress * 12.0);
  vec2 headPos = mix(uPath[segIdx].xy, uPath[segIdx].zw, segFrac);
  float headDist = distance(uv, headPos);
  float headRing = smoothstep(0.0085, 0.0065, headDist) - smoothstep(0.0065, 0.0045, headDist);
  float headCore = smoothstep(0.0040, 0.0020, headDist);
  col = mix(col, vec3(1.0), headRing * 0.85);
  col = mix(col, routeColor, headCore);

  // 2.5% film grain to kill banding
  float grain = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.025;
  col += grain;

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh)
    return null
  }
  return sh
}

const ROUTE_SESSION_KEY = "aplustre_living_chart_drawn"

export function LivingChart({
  variant = "night",
  intensity = 1.0,
  speed = 1.0,
  progress = 1.0,
  dashed = false,
  verdict = "neutral",
  interactive = true,
  ports = DEFAULT_PORTS,
}: LivingChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [fallbackMode, setFallbackMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return true
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true
    if (window.matchMedia("(prefers-contrast: more)").matches) return true
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } }
    if (nav.connection?.saveData) return true
    return false
  })

  const [drawProgress, setDrawProgress] = useState<number>(() => {
    if (typeof window === "undefined") return progress
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return progress
    if (sessionStorage.getItem(ROUTE_SESSION_KEY) === "1") return progress
    return 0
  })

  // One-time 1.2s route draw on first session view
  useEffect(() => {
    if (typeof window === "undefined") return
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      sessionStorage.getItem(ROUTE_SESSION_KEY) === "1"
    ) {
      return
    }
    sessionStorage.setItem(ROUTE_SESSION_KEY, "1")
    const start = performance.now()
    let raf = 0
    function step(now: number) {
      const t = Math.min(1, (now - start) / 1200)
      const eased = 1 - Math.pow(1 - t, 3)
      setDrawProgress(eased * progress)
      if (t < 1) {
        raf = window.requestAnimationFrame(step)
      }
    }
    raf = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(raf)
  }, [progress])

  const effectiveProgress =
    typeof window !== "undefined" && sessionStorage.getItem(ROUTE_SESSION_KEY) === "1" && drawProgress >= progress * 0.99
      ? progress
      : drawProgress

  // Store dynamic props in refs so WebGL loop reads latest values without re-initializing context
  const stateRef = useRef({
    variant,
    intensity,
    speed,
    progress: effectiveProgress,
    dashed,
    verdict,
  })
  stateRef.current = {
    variant,
    intensity,
    speed,
    progress: effectiveProgress,
    dashed,
    verdict,
  }

  useEffect(() => {
    if (fallbackMode) return
    const canvas = canvasRef.current
    if (!canvas) return

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      powerPreference: "low-power",
    })
    if (!gl) {
      setFallbackMode(true)
      return
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
    if (!vs || !fs) {
      setFallbackMode(true)
      return
    }

    const prog = gl.createProgram()
    if (!prog) {
      setFallbackMode(true)
      return
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallbackMode(true)
      return
    }

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const aPos = gl.getAttribLocation(prog, "aPos")
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const locs = {
      uRes: gl.getUniformLocation(prog, "uRes"),
      uTime: gl.getUniformLocation(prog, "uTime"),
      uScroll: gl.getUniformLocation(prog, "uScroll"),
      uPointer: gl.getUniformLocation(prog, "uPointer"),
      uPointerStrength: gl.getUniformLocation(prog, "uPointerStrength"),
      uIntensity: gl.getUniformLocation(prog, "uIntensity"),
      uProgress: gl.getUniformLocation(prog, "uProgress"),
      uDashed: gl.getUniformLocation(prog, "uDashed"),
      uBg: gl.getUniformLocation(prog, "uBg"),
      uInk: gl.getUniformLocation(prog, "uInk"),
      uAccent: gl.getUniformLocation(prog, "uAccent"),
      uVerdictCol: gl.getUniformLocation(prog, "uVerdictCol"),
      uVerdictMix: gl.getUniformLocation(prog, "uVerdictMix"),
      uPath: gl.getUniformLocation(prog, "uPath[0]"),
    }

    let dprScale = Math.min(window.devicePixelRatio || 1, 1.5)
    function resize() {
      if (!canvas || !gl) return
      const w = Math.floor(window.innerWidth * dprScale)
      const h = Math.floor(window.innerHeight * dprScale)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
    }
    resize()

    const pointer = { x: -10, y: -10, strength: 0 }
    let scrollNorm = window.scrollY / Math.max(window.innerHeight, 1)
    let simTime = 0
    let lastNow = performance.now()
    let raf = 0
    let contextLost = false

    function onMove(e: MouseEvent) {
      if (!interactive) return
      const aspect = window.innerWidth / Math.max(window.innerHeight, 1)
      pointer.x = (e.clientX / window.innerWidth) * aspect
      pointer.y = 1 - e.clientY / Math.max(window.innerHeight, 1)
      pointer.strength = 1.0
    }

    function onScroll() {
      scrollNorm = window.scrollY / Math.max(window.innerHeight, 1)
    }

    function onContextLost(e: Event) {
      e.preventDefault()
      contextLost = true
      window.cancelAnimationFrame(raf)
    }

    function onContextRestored() {
      contextLost = false
      lastNow = performance.now()
      raf = window.requestAnimationFrame(render)
    }

    window.addEventListener("resize", resize)
    window.addEventListener("mousemove", onMove, { passive: true })
    window.addEventListener("scroll", onScroll, { passive: true })
    canvas.addEventListener("webglcontextlost", onContextLost)
    canvas.addEventListener("webglcontextrestored", onContextRestored)

    function render(now: number) {
      if (!gl || !canvas || contextLost) return
      if (document.hidden) {
        lastNow = now
        raf = window.requestAnimationFrame(render)
        return
      }

      const dtMs = now - lastNow
      lastNow = now

      // Adaptive resolution downscaling if frame time > 20ms
      if (dtMs > 22 && dprScale > 0.75) {
        dprScale = Math.max(0.75, dprScale - 0.25)
        resize()
      }

      const st = stateRef.current
      simTime += (dtMs / 1000) * st.speed
      pointer.strength = Math.max(0, pointer.strength - dtMs / 1200)

      gl.useProgram(prog)
      gl.uniform2f(locs.uRes, canvas.width, canvas.height)
      gl.uniform1f(locs.uTime, simTime)
      gl.uniform1f(locs.uScroll, scrollNorm)
      gl.uniform2f(locs.uPointer, pointer.x, pointer.y)
      gl.uniform1f(locs.uPointerStrength, pointer.strength)
      gl.uniform1f(locs.uIntensity, st.intensity)
      gl.uniform1f(locs.uProgress, st.progress)
      gl.uniform1f(locs.uDashed, st.dashed ? 1.0 : 0.0)
      gl.uniform4fv(locs.uPath, ROUTE_SEGMENTS)

      if (st.variant === "night") {
        gl.uniform3f(locs.uBg, 6 / 255, 18 / 255, 43 / 255) // #06122B
        gl.uniform3f(locs.uInk, 111 / 255, 168 / 255, 220 / 255) // #6FA8DC
        gl.uniform3f(locs.uAccent, 1.0, 107 / 255, 44 / 255) // #FF6B2C
      } else {
        gl.uniform3f(locs.uBg, 243 / 255, 242 / 255, 238 / 255) // #F3F2EE archival paper
        gl.uniform3f(locs.uInk, 14 / 255, 23 / 255, 41 / 255) // #0E1729 marine slate
        gl.uniform3f(locs.uAccent, 232 / 255, 83 / 255, 29 / 255) // #E8531D
      }

      if (st.verdict === "clean") {
        gl.uniform3f(locs.uVerdictCol, 46 / 255, 196 / 255, 166 / 255) // #2EC4A6
        gl.uniform1f(locs.uVerdictMix, 0.85)
      } else if (st.verdict === "warning") {
        gl.uniform3f(locs.uVerdictCol, 245 / 255, 184 / 255, 61 / 255) // #F5B83D
        gl.uniform1f(locs.uVerdictMix, 0.9)
      } else if (st.verdict === "alert") {
        gl.uniform3f(locs.uVerdictCol, 255 / 255, 77 / 255, 79 / 255) // #FF4D4F
        gl.uniform1f(locs.uVerdictMix, 0.95)
      } else {
        gl.uniform3f(locs.uVerdictCol, 1.0, 107 / 255, 44 / 255)
        gl.uniform1f(locs.uVerdictMix, 0.0)
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      raf = window.requestAnimationFrame(render)
    }

    raf = window.requestAnimationFrame(render)

    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("scroll", onScroll)
      canvas.removeEventListener("webglcontextlost", onContextLost)
      canvas.removeEventListener("webglcontextrestored", onContextRestored)
      gl.deleteBuffer(buf)
      gl.deleteProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [fallbackMode, interactive])

  const inkColor = variant === "night" ? "#FFFFFF" : "#0B1F44"
  const bgFallback = variant === "night" ? "#06122B" : "#F3F2EE"
  const accentColor =
    verdict === "clean"
      ? "#2EC4A6"
      : verdict === "warning"
        ? "#F5B83D"
        : verdict === "alert"
          ? "#FF4D4F"
          : variant === "night"
            ? "#FF6B2C"
            : "#E8531D"

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{ backgroundColor: bgFallback }}
    >
      {!fallbackMode && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full block"
        />
      )}

      {/* Chart Furniture Overlay (5% neatline, 48px faint graticule, compass rose, port labels) */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full"
      >
        {/* Static SVG fallback contours + route when WebGL2/motion is off */}
        {fallbackMode && (
          <g fill="none">
            <path
              d="M 520 880 C 660 720 840 760 1010 620 C 1180 480 1310 520 1440 390"
              stroke={variant === "night" ? "#6FA8DC" : "#0B1F44"}
              strokeOpacity={0.22 * intensity}
              strokeWidth={1}
            />
            <path
              d="M 640 880 C 780 750 930 780 1090 660 C 1240 550 1350 580 1440 480"
              stroke={variant === "night" ? "#6FA8DC" : "#0B1F44"}
              strokeOpacity={0.3 * intensity}
              strokeWidth={1.5}
            />
            <path
              d="M 510 684 C 710 378 980 504 1248 216"
              stroke={accentColor}
              strokeWidth={1.75}
              strokeDasharray={dashed ? "6 6" : undefined}
              strokeOpacity={0.9}
            />
          </g>
        )}

        {/* Neatline 5% inset frame + faint graticule */}
        <rect
          x="36"
          y="28"
          width="1368"
          height="844"
          fill="none"
          stroke={inkColor}
          strokeOpacity={0.07}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />

        {/* Top-right faint compass rose (8% alpha) */}
        <g
          transform="translate(1338, 86)"
          stroke={inkColor}
          strokeOpacity={0.08}
          strokeWidth={1}
          fill="none"
        >
          <circle cx="0" cy="0" r="40" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="-50" x2="0" y2="50" vectorEffect="non-scaling-stroke" />
          <line x1="-50" y1="0" x2="50" y2="0" vectorEffect="non-scaling-stroke" />
          <line x1="-34" y1="-34" x2="34" y2="34" vectorEffect="non-scaling-stroke" />
          <line x1="-34" y1="34" x2="34" y2="-34" vectorEffect="non-scaling-stroke" />
        </g>

        {/* Port Labels (fade in as route passes) */}
        {ports.map((port) => {
          const [px, py] = evalBezier(port.t)
          // Map normalized (x in 0..1.77, y in 0..1) into 1440x900 viewBox (y flipped)
          const sx = (px / 1.6) * 1440
          const sy = (1 - py) * 900
          const visible = effectiveProgress >= port.t
          return (
            <text
              key={port.name}
              x={sx}
              y={sy + 20}
              textAnchor="middle"
              fill={variant === "night" ? "#B9C7DC" : "#475467"}
              fontSize="11"
              fontWeight="600"
              letterSpacing="1.6"
              style={{
                fontFamily: "var(--font-sans)",
                opacity: visible ? 0.85 : 0,
                transition: "opacity 240ms ease-out",
              }}
            >
              {port.name}
            </text>
          )
        })}
      </svg>
    </div>
  )
}
