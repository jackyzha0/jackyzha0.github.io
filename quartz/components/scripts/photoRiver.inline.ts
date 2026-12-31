// Rivers of photos in place of the scene breaks (---) in a post. Each band drifts left to right on its
// own and loops; scrolling pushes it along, and it can be dragged. Photos run through the
// post in file order, so the first band has the earliest ones and the last band the latest.

const config = {
  size: 160, // longest side of the nearest photos, px
  gap: 75, // rough gap between photos, px. negative overlaps them
  drift: 20, // speed when left alone, px/s
  flow: 0.25, // how far scrolling past a band pushes it, in screen widths
  parallax: 0.25, // sideways: near photos move this much faster than far ones, and vice versa
  lift: 55, // up/down: how far near and far photos shift apart while scrolling past, px
  mouse: 5, // how far the nearest photos shift with the cursor, px
  blur: 24, // blur at the left and right edges, px. the middle third is always clear
  float: 0.35, // 0..1, how long photos keep gliding after a scroll
}

const LOAD_AHEAD = 0.75 // start loading a band this many screens before it's visible
const LOAD_DELAY = 120 // ms it must stay in range first, so fast jumps skip what they pass
const MOMENTUM = 0.8 // seconds a band takes to slow back down after being let go

type Photo = {
  el: HTMLImageElement
  src: string
  depth: number // 0 far .. 1 near
  x: number
  y: number
  blur: number
  requested: boolean
}

type Band = {
  el: HTMLElement
  photos: Photo[]
  hr: HTMLElement // the scene break this band stands in for
  loop: number // distance after which the band repeats, px
  pos: number // distance travelled, px
  v: number // leftover speed from a drag, px/s
  ease: number // 0..1, share of the normal drift, which fades back in after a drag
  ready: boolean
  timer: number
}

type Spring = { at: number; v: number; to: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
const spring = (at = 0): Spring => ({ at, v: 0, to: at })
// stable per-photo randomness, so the layout survives reloads and resizes
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

// Critically damped: trails its target, keeps gliding once that stops, and eases into
// place without swinging back. `slack` makes near photos glide for longer than far ones.
function step(s: Spring, dt: number, slack: number) {
  const omega = lerp(12, 1.5, config.float * slack)
  for (let left = dt; left > 0; left -= 1 / 240) {
    const h = Math.min(left, 1 / 240)
    s.v += ((s.to - s.at) * omega * omega - s.v * 2 * omega) * h
    s.at += s.v * h
  }
}

function setupPhotoRiver(source: HTMLElement, article: HTMLElement) {
  const srcs = (JSON.parse(source.dataset.photoRiver!) as string[]).map(
    (src) => new URL(src, window.location.href).href,
  )
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
  const sidebar = [...document.querySelectorAll<HTMLElement>(".sidebar > *")]

  let bands: Band[] = []
  let held: { band: Band; id: number; x: number; at: number } | null = null
  let vw = 0
  let vh = 0
  let frame = 0
  let last = 0

  // far photos follow the scroll closely, near ones more loosely
  const tight = spring(window.scrollY)
  const loose = spring(window.scrollY)
  const mouseX = spring()
  const mouseY = spring()

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const band = bands.find((b) => b.el === target)
        if (!band) continue
        clearTimeout(band.timer)
        if (!isIntersecting) continue
        band.timer = window.setTimeout(() => {
          band.ready = true
          schedule()
        }, LOAD_DELAY)
      }
    },
    { rootMargin: `${LOAD_AHEAD * 100}% 0px` },
  )

  function clear() {
    observer.disconnect()
    held = null
    for (const band of bands) {
      clearTimeout(band.timer)
      band.el.remove()
      band.hr.style.removeProperty("display")
    }
  }

  function build() {
    const old = bands
    clear()
    vw = document.documentElement.clientWidth
    vh = window.innerHeight

    const spots = [...article.querySelectorAll<HTMLElement>(":scope > hr")]
    const size = Math.min(config.size, vw * 0.62)
    const height = size * 1.35
    const gap = config.gap * (config.gap > 0 ? clamp(vw / 1100, 0.35, 1) : 1)
    const spacing = Math.max(size * 0.8 + gap, 40)
    // the shortest loop where photos (and their blur) always wrap around off screen
    const shortest = (vw + size + config.mouse * 2 + 120) / (1 - config.parallax)
    const left = article.getBoundingClientRect().left

    bands = spots.map((hr, s) => {
      const el = document.createElement("div")
      el.className = "river-band"
      el.setAttribute("aria-hidden", "true")
      el.style.width = `${vw}px`
      el.style.height = `${height}px`
      el.style.marginLeft = `${-left}px`

      // every photo is used exactly once: each band gets the next equal slice of them, and
      // loops for as long as that takes. a slice too short to fill the screen is spread out
      const first = Math.floor((s * srcs.length) / spots.length)
      const count = Math.floor(((s + 1) * srcs.length) / spots.length) - first
      const loop = Math.max(count * spacing, shortest)
      const pitch = loop / Math.max(count, 1)

      const photos = Array.from({ length: count }, (_, n): Photo => {
        const i = first + n
        const depth = rand(i, 1)
        const max = size * lerp(0.6, 1, depth)
        const img = document.createElement("img")
        img.alt = ""
        img.draggable = false
        img.style.maxWidth = img.style.maxHeight = `${max}px`
        img.style.zIndex = String(Math.round(depth * 99))
        el.appendChild(img)
        return {
          el: img,
          src: srcs[i],
          depth,
          // the earliest photo starts on the right, later ones follow it in from the left
          x: vw * 0.35 - (n + (rand(i, 2) - 0.5) * 0.8) * pitch,
          y: height / 2 + (rand(i, 3) - 0.5) * (height - max),
          blur: 0,
          requested: false,
        }
      })

      hr.before(el)
      hr.style.display = "none"
      const pos = old[s]?.pos ?? 0
      return { el, photos, hr, loop, pos, v: 0, ease: 1, ready: false, timer: 0 }
    })
    bands.forEach((band) => observer.observe(band.el))
    schedule()
  }

  function load(photo: Photo) {
    photo.requested = true
    photo.el.src = photo.src
    // decode first, so a photo never janks the scroll by decoding mid-paint
    photo.el.decode().then(
      () => photo.el.classList.add("loaded"),
      () => {},
    )
  }

  // returns whether anything is still moving
  function moveSprings(dt: number, still: boolean): boolean {
    const scroll = window.scrollY
    for (const s of [tight, loose]) {
      s.to = scroll
      // cap how far behind it can fall, so jumping down the page isn't a slingshot
      s.at = clamp(s.at, scroll - vh / 2, scroll + vh / 2)
    }
    const before = mouseX.at
    step(tight, dt, 0.6)
    step(loose, dt, 1)
    step(mouseX, dt, 1)
    step(mouseY, dt, 1)
    // the mouse may slow a river a little, but never stop it or push it upstream
    const fastest = (0.4 * config.drift) / config.mouse
    if (mouseX.at - before > fastest * dt) {
      mouseX.at = before + fastest * dt
      mouseX.v = fastest
    }

    let moving = false
    for (const s of [tight, loose, mouseX, mouseY]) {
      const near = s === tight || s === loose ? 0.2 : 0.002
      if (still || (Math.abs(s.to - s.at) < near && Math.abs(s.v) < near * 5)) {
        s.at = s.to
        s.v = 0
      } else {
        moving = true
      }
    }
    return moving
  }

  function place(band: Band, rect: DOMRect, still: boolean) {
    const range = vh + rect.height
    const progress = still ? 0 : (vh - rect.top) / range - 0.5 // -0.5 entering .. 0.5 leaving
    for (const photo of band.photos) {
      const near = photo.depth * 2 - 1 // -1 far .. 1 near
      const lag = lerp(tight.at, loose.at, photo.depth) - window.scrollY
      const t = progress + lag / range
      const mouse = still ? 0 : config.mouse * lerp(0.2, 1, photo.depth)

      // wrap around the loop, then spread out from the center by depth. near photos cross
      // the screen faster, but nothing drifts out of order or bunches up over time
      const turns = (photo.x + band.pos + t * config.flow * vw) / band.loop + 0.5
      const x =
        (turns - Math.floor(turns) - 0.5) * band.loop * (1 + near * config.parallax) -
        mouseX.at * mouse
      const y =
        photo.y -
        t * near * config.lift -
        mouseY.at * mouse * 0.4 -
        50 * Math.tanh(lag * 0.003) * lerp(0.4, 1, photo.depth)

      if (!photo.requested && band.ready && Math.abs(x) < vw / 2 + 350) load(photo)

      // 0 through the middle third, 1 at the left and right edges
      const edge = clamp((Math.abs(x) / (vw / 2) - 1 / 3) / (2 / 3), 0, 1.2)
      const blur = Math.round(edge ** 1.3 * config.blur * 2) / 2
      if (blur !== photo.blur) {
        photo.blur = blur
        photo.el.style.filter = blur ? `blur(${blur}px)` : ""
      }
      photo.el.style.transform = `translate(${(vw / 2 + x).toFixed(2)}px, ${y.toFixed(2)}px) translate(-50%, -50%)`
    }
  }

  function render(now: number) {
    frame = 0
    const still = reduced.matches
    const dt = Math.min(now - last, 50) / 1000 // so returning to the tab doesn't jump
    last = now
    let busy = moveSprings(dt, still)

    // read every position before writing any style
    const rects = bands.map((band) => band.el.getBoundingClientRect())
    const sides = sidebar.map((el) => el.getBoundingClientRect())
    const visible = rects.filter((r) => r.bottom > -100 && r.top < vh + 100)
    if (visible.length > 0 && !still) busy = true

    bands.forEach((band, i) => {
      if (band !== held?.band) {
        const slow = Math.exp(-dt / MOMENTUM)
        band.ease = 1 - (1 - band.ease) * slow
        band.v = still || Math.abs(band.v) < 1 ? 0 : band.v * slow
        // wait for the reader: a band only drifts while it's on screen
        const drift = still || !visible.includes(rects[i]) ? 0 : config.drift * band.ease
        band.pos += (drift + band.v) * dt
      }
      if (rects[i].bottom > -vh && rects[i].top < vh * 2) place(band, rects[i], still)
    })

    // sidebar text steps aside while a river passes behind it. only when the sidebar is
    // sticky, otherwise it scrolls with the page and never meets one
    sidebar.forEach((el, i) => {
      let opacity = 1
      if (getComputedStyle(el.parentElement!).position === "sticky") {
        for (const r of visible) {
          const apart = Math.max(r.top - sides[i].bottom, sides[i].top - r.bottom)
          opacity = Math.min(opacity, clamp(apart / 70))
        }
      }
      el.style.opacity = opacity === 1 ? "" : opacity.toFixed(3)
      el.style.pointerEvents = opacity < 0.3 ? "none" : ""
    })

    if (busy) schedule()
  }

  function schedule() {
    frame ||= requestAnimationFrame(render)
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || held) return
    const band = bands.find((b) => b.el.contains(e.target as Node))
    if (!band) return
    band.el.setPointerCapture(e.pointerId)
    band.el.classList.add("held")
    band.v = 0
    held = { band, id: e.pointerId, x: e.clientX, at: e.timeStamp }
  }

  function onPointerMove(e: PointerEvent) {
    if (held && e.pointerId === held.id) {
      const dx = e.clientX - held.x
      const dt = Math.max(e.timeStamp - held.at, 1) / 1000
      held.band.pos += dx
      held.band.v = lerp(held.band.v, dx / dt, 1 - Math.exp(-dt / 0.04))
      held.x = e.clientX
      held.at = e.timeStamp
    } else if (!held && e.pointerType === "mouse") {
      mouseX.to = (e.clientX / vw) * 2 - 1
      mouseY.to = (e.clientY / vh) * 2 - 1
    } else {
      return
    }
    schedule()
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerId !== held?.id) return
    const { band, at } = held
    band.el.classList.remove("held")
    const paused = e.timeStamp - at > 80 // stopped moving before letting go
    band.v = paused ? 0 : clamp(band.v, -2500, 2500)
    band.ease = 0
    held = null
    schedule()
  }

  function onResize() {
    // phones resize the height whenever the address bar hides, which needs no rebuild
    if (document.documentElement.clientWidth !== vw) build()
    vh = window.innerHeight
    schedule()
  }

  window.addEventListener("scroll", schedule, { passive: true })
  window.addEventListener("resize", onResize)
  window.addEventListener("pointerdown", onPointerDown)
  window.addEventListener("pointermove", onPointerMove, { passive: true })
  window.addEventListener("pointerup", onPointerUp)
  window.addEventListener("pointercancel", onPointerUp)
  build()

  // the bands push everything below them down, so land on a linked heading again
  if (window.location.hash) {
    const id = decodeURIComponent(window.location.hash.slice(1))
    document.getElementById(id)?.scrollIntoView({ behavior: "instant" })
  }

  window.addCleanup(() => {
    cancelAnimationFrame(frame)
    clear()
    window.removeEventListener("scroll", schedule)
    window.removeEventListener("resize", onResize)
    window.removeEventListener("pointerdown", onPointerDown)
    window.removeEventListener("pointermove", onPointerMove)
    window.removeEventListener("pointerup", onPointerUp)
    window.removeEventListener("pointercancel", onPointerUp)
    for (const el of sidebar) {
      el.style.removeProperty("opacity")
      el.style.removeProperty("pointer-events")
    }
  })
}

document.addEventListener("nav", () => {
  const source = document.querySelector<HTMLElement>("[data-photo-river]")
  const article = document.querySelector<HTMLElement>("#quartz-body > .center > article")
  if (source && article) setupPhotoRiver(source, article)
})
