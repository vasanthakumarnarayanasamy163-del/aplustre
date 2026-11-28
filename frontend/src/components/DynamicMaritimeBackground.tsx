import { useEffect, useRef } from "react"

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  hue: "blue" | "teal" | "sky"
}

interface DynamicMaritimeBackgroundProps {
  variant?: "workspace" | "login"
}

export function DynamicMaritimeBackground({
  variant = "workspace",
}: DynamicMaritimeBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let animId = 0
    let width = (canvas.width = window.innerWidth)
    let height = (canvas.height = window.innerHeight)

    const pointer = { x: width * 0.5, y: height * 0.4, active: false }
    const count = variant === "login" ? 44 : 34
    const hues: Particle["hue"][] = ["blue", "teal", "sky"]

    const particles: Particle[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.42,
      vy: (Math.random() - 0.5) * 0.34,
      radius: 1.6 + Math.random() * 2.1,
      hue: hues[i % hues.length],
    }))

    function colorFor(hue: Particle["hue"], alpha: number) {
      if (hue === "teal") return `rgba(15, 139, 109, ${alpha})`
      if (hue === "sky") return `rgba(14, 165, 233, ${alpha})`
      return `rgba(20, 89, 179, ${alpha})`
    }

    function drawFrame(time: number) {
      if (!ctx) return
      ctx.clearRect(0, 0, width, height)

      // 1. Subtle animated ocean horizon wave ribbons at bottom
      const waveCount = 2
      for (let w = 0; w < waveCount; w++) {
        ctx.beginPath()
        const baseY = height - (w === 0 ? 74 : 42)
        const amp = w === 0 ? 22 : 15
        const freq = w === 0 ? 0.0032 : 0.0044
        const speed = time * (w === 0 ? 0.00055 : -0.00075)
        ctx.moveTo(0, height)
        for (let x = 0; x <= width; x += 24) {
          const y = baseY + Math.sin(x * freq + speed) * amp + Math.cos(x * 0.0018 - speed) * 8
          ctx.lineTo(x, y)
        }
        ctx.lineTo(width, height)
        ctx.closePath()
        const grad = ctx.createLinearGradient(0, baseY - amp, width, height)
        if (w === 0) {
          grad.addColorStop(0, "rgba(20, 89, 179, 0.14)")
          grad.addColorStop(0.5, "rgba(14, 165, 233, 0.12)")
          grad.addColorStop(1, "rgba(15, 139, 109, 0.16)")
        } else {
          grad.addColorStop(0, "rgba(15, 139, 109, 0.12)")
          grad.addColorStop(0.5, "rgba(20, 89, 179, 0.10)")
          grad.addColorStop(1, "rgba(14, 165, 233, 0.14)")
        }
        ctx.fillStyle = grad
        ctx.fill()
      }

      // 2. Move particles & connect nearby maritime route nodes
      const maxDist = variant === "login" ? 165 : 145
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]
        if (!reducedMotion) {
          p.x += p.vx
          p.y += p.vy

          if (pointer.active) {
            const dx = pointer.x - p.x
            const dy = pointer.y - p.y
            const dist = Math.hypot(dx, dy)
            if (dist < 180 && dist > 1) {
              p.x += (dx / dist) * 0.25
              p.y += (dy / dist) * 0.25
            }
          }

          if (p.x < -20) p.x = width + 20
          if (p.x > width + 20) p.x = -20
          if (p.y < -20) p.y = height + 20
          if (p.y > height + 20) p.y = -20
        }

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j]
          const dist = Math.hypot(p.x - q.x, p.y - q.y)
          if (dist < maxDist) {
            const alpha = (1 - dist / maxDist) * (variant === "login" ? 0.24 : 0.18)
            ctx.strokeStyle = colorFor(p.hue, alpha)
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(q.x, q.y)
            ctx.stroke()
          }
        }

        // Node glow + crisp core dot
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.radius * 2.4, 0, Math.PI * 2)
        ctx.fillStyle = colorFor(p.hue, 0.12)
        ctx.fill()

        ctx.beginPath()
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2)
        ctx.fillStyle = colorFor(p.hue, variant === "login" ? 0.58 : 0.46)
        ctx.fill()
      }
    }

    function loop(time: number) {
      drawFrame(time)
      if (!reducedMotion) {
        animId = window.requestAnimationFrame(loop)
      }
    }

    function onResize() {
      if (!canvas) return
      width = canvas.width = window.innerWidth
      height = canvas.height = window.innerHeight
      if (reducedMotion) drawFrame(0)
    }

    function onPointerMove(e: MouseEvent) {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
    }

    function onPointerLeave() {
      pointer.active = false
    }

    window.addEventListener("resize", onResize)
    window.addEventListener("mousemove", onPointerMove, { passive: true })
    window.addEventListener("mouseleave", onPointerLeave)

    animId = window.requestAnimationFrame(loop)

    return () => {
      window.cancelAnimationFrame(animId)
      window.removeEventListener("resize", onResize)
      window.removeEventListener("mousemove", onPointerMove)
      window.removeEventListener("mouseleave", onPointerLeave)
    }
  }, [variant])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
      <div
        className="absolute -top-28 right-[-6%] h-[28rem] w-[28rem] rounded-full bg-[#1459B3]/20 blur-3xl animate-aurora"
      />
      <div
        className="absolute bottom-[-12%] left-[4%] h-[26rem] w-[26rem] rounded-full bg-[#0F8B6D]/18 blur-3xl animate-aurora"
        style={{ animationDelay: "-7s" }}
      />
      <div
        className="absolute top-[34%] left-[38%] h-[20rem] w-[20rem] rounded-full bg-[#0EA5E9]/14 blur-3xl animate-aurora"
        style={{ animationDelay: "-3.5s" }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  )
}
