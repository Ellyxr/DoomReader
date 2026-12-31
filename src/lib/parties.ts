import type { Party } from '@/lib/celebrate'

/**
 * The celebrations themselves, loaded only when one is due (lib/celebrate). Two kinds: pieces flying on a canvas, and
 * little drawn scenes, moved by the `party-*` animations in index.css. All drawn here; nothing is downloaded.
 */

const LAST_MS = 3200
const SCENE_MS = 3600
const COLOURS = ['#f94f6d', '#ffb629', '#2fc58c', '#3d9bff', '#9b6bff', '#ff7a3d']

const between = (a: number, b: number) => a + Math.random() * (b - a)
const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]

export function throwParty(party: Party): Promise<void> {
  if (party === 'confetti') return onCanvas(party, confetti)
  if (party === 'fireworks') return onCanvas(party, fireworks)
  return onStage(party)
}

function layer(party: Party, el: HTMLElement) {
  el.dataset.party = party
  el.setAttribute('aria-hidden', 'true')
  el.classList.add('party')
  document.body.append(el)
}

/* ---------- on a canvas ---------- */

type Draw = (ctx: CanvasRenderingContext2D, t: number, dt: number) => void

function onCanvas(party: Party, make: (W: number, H: number) => Draw) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve()
  const W = innerWidth
  const H = innerHeight
  const dpr = Math.min(2, devicePixelRatio || 1)
  canvas.width = W * dpr
  canvas.height = H * dpr
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`
  layer(party, canvas)
  ctx.scale(dpr, dpr)
  const draw = make(W, H)
  return new Promise<void>(done => {
    const start = performance.now()
    let before = start
    const frame = (now: number) => {
      const t = now - start
      if (t >= LAST_MS) {
        canvas.remove()
        return done()
      }
      // a stutter must not fling the pieces
      const dt = Math.min(0.034, Math.max(0, now - before) / 1000)
      before = now
      ctx.clearRect(0, 0, W, H)
      ctx.globalAlpha = Math.min(1, (LAST_MS - t) / 700)
      draw(ctx, t, dt)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
}

/** From both bottom corners, in two bursts, falling over the whole screen. */
function confetti(W: number, H: number): Draw {
  // enough speed to get most of the way up, whatever the height of the screen
  const up = Math.sqrt(2 * 1100 * H) * 1.12
  const across = Math.min(W, 900)
  const pieces = [0, 260].flatMap(born =>
    [0, 1].flatMap(side =>
      Array.from({ length: 70 }, (_, i) => {
        const size = between(6, 11)
        const long = i % 6 === 0 // a few streamers among the squares and dots
        return {
          born,
          x: side ? W + 8 : -8,
          y: H * between(0.86, 1),
          vx: (side ? -1 : 1) * between(0.1, 1.15) * across,
          vy: -between(0.45, 1) * up,
          turn: between(0, Math.PI * 2),
          spin: between(-7, 7),
          // flipping over like paper
          flip: between(0, Math.PI * 2),
          flutter: between(5, 13),
          w: long ? 4 : size,
          h: long ? size * 2.4 : size * between(0.6, 1),
          round: i % 5 === 1,
          colour: any(COLOURS),
        }
      }),
    ),
  )
  return (ctx, t, dt) => {
    for (const p of pieces) {
      if (t < p.born) continue
      p.vx *= 1 - 1.5 * dt
      p.vy = Math.min(260, p.vy + 1100 * dt) // paper falls slowly
      p.x += (p.vx + Math.sin(p.flip) * 40) * dt
      p.y += p.vy * dt
      p.turn += p.spin * dt
      p.flip += p.flutter * dt
      if (p.y > H + 30) continue
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.turn)
      ctx.scale(1, Math.cos(p.flip))
      ctx.fillStyle = p.colour
      if (p.round) {
        ctx.beginPath()
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2)
        ctx.fill()
      } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
  }
}

/** Rockets climbing from the bottom and bursting, one after another. */
function fireworks(W: number, H: number): Draw {
  const RISE = 520
  const reach = Math.min(W, H) * 0.34
  const shells = Array.from({ length: 8 }, (_, i) => {
    const colour = COLOURS[i % COLOURS.length]
    const second = COLOURS[(i + 2) % COLOURS.length]
    const n = 46
    return {
      born: i * 230,
      // left, right and middle in turn
      x: W * [0.25, 0.75, 0.5, 0.15, 0.85, 0.4, 0.62, 0.5][i],
      y: H * between(0.16, 0.45),
      sparks: Array.from({ length: n }, (_, k) => ({
        angle: (k / n) * Math.PI * 2 * 2,
        far: (k < n / 2 ? 1 : 0.55) * reach * between(0.88, 1.05),
        colour: k < n / 2 ? colour : second,
      })),
      colour,
    }
  })
  return (ctx, t) => {
    const fade = ctx.globalAlpha
    ctx.lineCap = 'round'
    for (const s of shells) {
      const age = t - s.born
      if (age < 0) continue
      if (age < RISE) {
        const k = 1 - (1 - age / RISE) ** 2
        const y = H + (s.y - H) * k
        ctx.strokeStyle = s.colour
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(s.x, y)
        ctx.lineTo(s.x, y + 26 * (1 - k) + 5)
        ctx.stroke()
        continue
      }
      const a = (age - RISE) / 1250
      if (a >= 1) continue
      const out = 1 - (1 - a) ** 3
      const tail = 1 - (1 - Math.max(0, a - 0.09)) ** 3
      const drop = 60 * a * a
      ctx.globalAlpha = fade * (1 - a ** 2)
      ctx.lineWidth = 3.6 * (1 - a) + 1
      for (const p of s.sparks) {
        const [c, d] = [Math.cos(p.angle) * p.far, Math.sin(p.angle) * p.far]
        ctx.strokeStyle = p.colour
        ctx.beginPath()
        ctx.moveTo(s.x + c * tail, s.y + d * tail + drop)
        ctx.lineTo(s.x + c * out, s.y + d * out + drop)
        ctx.stroke()
      }
    }
    ctx.globalAlpha = fade
  }
}

/* ---------- little scenes ---------- */

const INK = '#2b2420'

/** Four-pointed twinkles at the given places: [x, y, size]. */
const twinkles = (at: [number, number, number][], colour = '#ffc531') =>
  at
    .map(
      ([x, y, s], i) =>
        `<g transform="translate(${x} ${y}) scale(${s})"><path class="party-twinkle party-d${i % 6}" fill="${colour}" d="M0-10C1.5-2.5 2.5-1.5 10 0 2.5 1.5 1.5 2.5 0 10-1.5 2.5-2.5 1.5-10 0-2.5-1.5-1.5-2.5 0-10Z"/></g>`,
    )
    .join('')

const FROG = `
<ellipse cx="200" cy="262" rx="112" ry="17" fill="#3f9b57"/><path d="M222 263 292 240 330 262 292 276Z" fill="var(--glow)"/>
<g class="party-leap">
  <ellipse cx="150" cy="240" rx="34" ry="17" fill="#57b368"/><ellipse cx="250" cy="240" rx="34" ry="17" fill="#57b368"/>
  <g class="party-wave-l"><path d="M150 188Q104 170 100 122" fill="none" stroke="#6cc77b" stroke-width="20" stroke-linecap="round"/><g fill="#6cc77b"><circle cx="88" cy="112" r="9"/><circle cx="101" cy="105" r="9"/><circle cx="114" cy="112" r="9"/></g></g>
  <g class="party-wave-r"><path d="M250 188Q296 170 300 122" fill="none" stroke="#6cc77b" stroke-width="20" stroke-linecap="round"/><g fill="#6cc77b"><circle cx="286" cy="112" r="9"/><circle cx="299" cy="105" r="9"/><circle cx="312" cy="112" r="9"/></g></g>
  <ellipse cx="200" cy="200" rx="66" ry="54" fill="#6cc77b"/><ellipse cx="200" cy="214" rx="44" ry="36" fill="#d8f3c9"/>
  <ellipse cx="200" cy="142" rx="76" ry="50" fill="#6cc77b"/>
  <circle cx="160" cy="98" r="26" fill="#6cc77b"/><circle cx="240" cy="98" r="26" fill="#6cc77b"/>
  <circle cx="160" cy="97" r="18" fill="#fff"/><circle cx="240" cy="97" r="18" fill="#fff"/>
  <circle cx="164" cy="98" r="11" fill="${INK}"/><circle cx="236" cy="98" r="11" fill="${INK}"/><circle cx="168" cy="93" r="4" fill="#fff"/><circle cx="240" cy="93" r="4" fill="#fff"/>
  <ellipse cx="142" cy="146" rx="11" ry="7" fill="#ff9aa8" opacity=".85"/><ellipse cx="258" cy="146" rx="11" ry="7" fill="#ff9aa8" opacity=".85"/>
  <path d="M164 142Q200 192 236 142Z" fill="#8c2f3f" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M184 160Q200 150 216 160 200 174 184 160Z" fill="#ff8095"/>
</g>`

/** One of the round little creatures, at x, with its own colour and turn to hop. */
const critter = (x: number, body: string, shade: string, cheek: string, turn: number, face: string) => `
<g transform="translate(${x} 0)"><ellipse cx="0" cy="258" rx="42" ry="7" fill="#000" opacity=".1"/><g class="party-hop party-d${turn}">
  <path d="M0 146Q-2 132-16 126-18 142 0 146ZM0 146Q4 128 20 124 20 142 0 146Z" fill="#74c06b"/><path d="M0 162V144" stroke="#5aa552" stroke-width="4" stroke-linecap="round"/>
  <ellipse cx="-18" cy="251" rx="13" ry="8" fill="${shade}"/><ellipse cx="18" cy="251" rx="13" ry="8" fill="${shade}"/>
  <path d="M-46 210C-46 176-28 160 0 160S46 176 46 210 30 252 0 252-46 244-46 210Z" fill="${body}" stroke="${INK}" stroke-width="3.5"/>
  <g class="party-wave-l"><ellipse cx="-49" cy="200" rx="9" ry="14" transform="rotate(38 -49 200)" fill="${body}" stroke="${INK}" stroke-width="3.5"/></g>
  <g class="party-wave-r"><ellipse cx="49" cy="200" rx="9" ry="14" transform="rotate(-38 49 200)" fill="${body}" stroke="${INK}" stroke-width="3.5"/></g>
  <ellipse cx="-28" cy="216" rx="9" ry="6" fill="${cheek}"/><ellipse cx="28" cy="216" rx="9" ry="6" fill="${cheek}"/>${face}
</g></g>`
const eyes = `<ellipse cx="-16" cy="203" rx="5.5" ry="7" fill="${INK}"/><ellipse cx="16" cy="203" rx="5.5" ry="7" fill="${INK}"/><circle cx="-14" cy="200" r="2.2" fill="#fff"/><circle cx="18" cy="200" r="2.2" fill="#fff"/>`
const CRITTERS =
  critter(84, '#ffe3d3', '#f5c8b0', '#ff9c94', 2, `<path d="M-22 205Q-16 196-10 205M10 205Q16 196 22 205M-7 213Q0 224 7 213Z" fill="#e5737c" fill-opacity="0" stroke="${INK}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`) +
  critter(316, '#d9f0e4', '#b9dfcb', '#ffa7ab', 4, `${eyes}<path d="M-6 212Q-3 217 0 212 3 217 6 212" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`) +
  critter(200, '#fffdf8', '#efe6d8', '#ffb0b5', 0, `${eyes}<ellipse cx="0" cy="219" rx="6" ry="7.5" fill="#d9566a" stroke="${INK}" stroke-width="3"/><g fill="#7cc6ff"><path class="party-tear" d="M-20 214q-6 9 0 11 6-2 0-11Z"/><path class="party-tear party-d3" d="M20 214q-6 9 0 11 6-2 0-11Z"/></g>`) +
  twinkles([[40, 130, 1.1], [142, 120, 1.4], [258, 116, 1.2], [360, 134, 1.3], [150, 196, 0.8], [262, 190, 0.9]])

const wheel = (x: number) =>
  `<g transform="translate(${x} 232)"><circle r="27" fill="#2c2c34"/><g class="party-wheel"><circle r="15" fill="#dfe4ea"/><path d="M0-15V15M-15 0H15" stroke="#8a93a0" stroke-width="4"/><circle r="5" fill="#8a93a0"/></g></g>`
const JEEPNEY = `
<g fill="#b9bec7" opacity=".7"><circle class="party-puff" cx="404" cy="226" r="9"/><circle class="party-puff party-d2" cx="404" cy="226" r="9"/><circle class="party-puff party-d4" cx="404" cy="226" r="9"/></g>
<g class="party-rattle">
  <path d="M96 96H372Q384 96 384 108V116H88V108Q88 96 96 96Z" fill="#e8374a"/><path d="M88 116H384V124H88Z" fill="#ffc531"/>
  <rect x="150" y="70" width="180" height="26" rx="5" fill="#fff" stroke="#1f4fa8" stroke-width="4"/><text x="240" y="89" text-anchor="middle" font-size="16" font-weight="900" fill="#1f4fa8">BASA NA, BES!</text>
  <path d="M110 124H382V226H30Q22 226 22 214V184Q22 172 36 170L92 162Z" fill="#dfe4ea"/>
  <path d="M112 132H150V164H100Z" fill="#a8dcf5"/><path d="M116 158 134 134H142L122 162Z" fill="#fff" opacity=".6"/>
  ${[164, 218, 272, 326].map(x => `<rect x="${x}" y="132" width="44" height="32" rx="4" fill="#a8dcf5"/>`).join('')}
  <g class="party-nod"><circle cx="186" cy="150" r="11" fill="#c98a5e"/><path d="M175 149a11 11 0 0 1 22 0Z" fill="${INK}"/></g><g class="party-nod party-d2"><circle cx="240" cy="150" r="11" fill="#e0a77c"/><path d="M229 149a11 11 0 0 1 22 0Z" fill="#7a4a2b"/></g><g class="party-nod party-d4"><circle cx="294" cy="150" r="11" fill="#b97950"/><path d="M283 149a11 11 0 0 1 22 0Z" fill="${INK}"/></g><g class="party-nod party-d1"><circle cx="126" cy="152" r="10" fill="#c98a5e"/><path d="M115 149h22l3-3a13 13 0 0 0-25 0Z" fill="#e8374a"/></g>
  <path d="M92 172H382V186H66Z" fill="#1f4fa8"/><path d="M58 186H382V198H40Z" fill="#ffc531"/><path d="M34 198H382V210H26Z" fill="#e8374a"/>
  ${[120, 160, 200, 240, 280, 320, 360].map(x => `<path d="M${x} 173.500l2 4 4.500.500-3.300 3 .900 4.300-4.100-2.200-4.100 2.200.900-4.300-3.300-3 4.500-.500Z" fill="#fff"/>`).join('')}
  <circle cx="34" cy="188" r="10" fill="#fff6c9" stroke="#8a93a0" stroke-width="4"/><path d="M16 214H60V226H16Z" fill="#8a93a0"/>
  <path d="M62 166q-2-14 8-20l-2-6 7 4q10 2 8 12l-6 0-3 9Z" fill="#f4f6f8" stroke="#8a93a0" stroke-width="2.500"/>
  <path d="M88 116l-10 0M384 100l8-10" stroke="#8a93a0" stroke-width="4" stroke-linecap="round"/><path class="party-flap" d="M392 90l22-6-6 9 8 7-24 0Z" fill="#ffc531"/>
</g>${wheel(100)}${wheel(322)}`

const VIDEOKE = `
<ellipse cx="200" cy="276" rx="130" ry="9" fill="#000" opacity=".12"/>
<rect x="66" y="52" width="268" height="186" rx="18" fill="#34303c"/><rect x="82" y="68" width="236" height="140" rx="8" fill="#1b2fa3"/>
<circle cx="112" cy="223" r="6" fill="#f94f6d"/><circle cx="132" cy="223" r="6" fill="#ffc531"/><rect x="220" y="219" width="92" height="8" rx="4" fill="#57526320"/><rect x="220" y="219" width="92" height="8" rx="4" fill="#6b6577"/>
<path d="M112 238H142L134 272H106ZM258 238H288L294 272H266Z" fill="#34303c"/>
<text x="200" y="98" text-anchor="middle" font-size="19" font-weight="900" fill="#ffe34d" letter-spacing="3">YOUR SCORE</text>
<text class="party-score" data-score x="200" y="160" text-anchor="middle" font-size="66" font-weight="900" fill="#fff" stroke="#f94f6d" stroke-width="5" paint-order="stroke">0</text>
<text class="party-blink" x="200" y="194" text-anchor="middle" font-size="14" font-weight="900" fill="#7dffb0">PWEDE NANG MAG-CONCERT!</text>
<g class="party-sing"><path d="M352 262Q392 236 366 196" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M340 140 358 134 372 196 360 200Z" fill="#4a4654"/><circle cx="346" cy="124" r="19" fill="#c9ced8"/><path d="M331 118Q346 126 361 118M334 134Q346 126 360 132M346 105V143" stroke="#8a93a0" stroke-width="2.500" fill="none"/></g>
<g font-size="34" font-weight="900"><text class="party-note" x="34" y="150" fill="#f94f6d">♪</text><text class="party-note party-d2" x="20" y="210" fill="#3d9bff">♫</text><text class="party-note party-d4" x="372" y="96" fill="#2fc58c">♪</text></g>
${twinkles([[100, 130, 1], [302, 122, 1.2], [104, 178, 0.8], [300, 178, 0.9]])}`

const CAPYBARA = `
<g fill="none" stroke="#b7c3cf" stroke-width="6" stroke-linecap="round" opacity=".8"><path class="party-steam" d="M92 176q-10-12 0-24t0-24"/><path class="party-steam party-d2" d="M312 172q-10-12 0-24t0-24"/><path class="party-steam party-d4" d="M344 190q-10-12 0-24t0-24"/></g>
<g class="party-bob">
  <g class="party-fruit"><circle cx="196" cy="62" r="19" fill="#ff9d2e"/><path d="M196 45q10-12 20-6-6 10-20 6Z" fill="#5aa552"/><circle cx="189" cy="56" r="4" fill="#ffc685"/></g>
  <path d="M130 240Q122 148 146 112 160 82 204 80 262 80 276 118 286 152 284 240Z" fill="#a9764a"/>
  <ellipse cx="150" cy="96" rx="13" ry="15" fill="#8a5c37"/><ellipse cx="256" cy="94" rx="13" ry="15" fill="#8a5c37"/><ellipse cx="151" cy="98" rx="6" ry="8" fill="#6f4727"/><ellipse cx="255" cy="96" rx="6" ry="8" fill="#6f4727"/>
  <path d="M162 146Q164 126 204 126T246 146V176Q244 198 204 198T162 176Z" fill="#8f6039"/>
  <path d="M186 142q6-5 12 1M210 143q6-6 12-1" stroke="${INK}" stroke-width="5" stroke-linecap="round" fill="none"/>
  <path d="M190 172Q197 180 204 172 211 180 218 172" stroke="${INK}" stroke-width="4" stroke-linecap="round" fill="none"/>
  <path d="M146 126q9 7 18 0M244 126q9 7 18 0" stroke="${INK}" stroke-width="5" stroke-linecap="round" fill="none"/>
  <ellipse cx="146" cy="152" rx="10" ry="6" fill="#ff9c84" opacity=".7"/><ellipse cx="262" cy="152" rx="10" ry="6" fill="#ff9c84" opacity=".7"/>
</g>
<path class="party-water" d="M20 214q22-12 45 0t45 0 45 0 45 0 45 0 45 0 45 0 45 0V262Q380 280 350 280H50Q20 280 20 262Z" fill="#8fd6ee"/>
<path d="M44 238q16-7 32 0M300 246q16-7 32 0M164 252q16-7 32 0" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".8"/>
<g class="party-float"><circle cx="78" cy="216" r="13" fill="#ffb14d"/><path d="M78 204q6-8 13-4-4 7-13 4Z" fill="#5aa552"/></g><g class="party-float party-d3"><circle cx="326" cy="222" r="13" fill="#ffb14d"/><path d="M326 210q6-8 13-4-4 7-13 4Z" fill="#5aa552"/></g>`

/** Rings of shapes blooming out from a star. */
function shapes() {
  const one = [
    (c: string) => `<circle r="13" fill="${c}"/>`,
    (c: string) => `<rect x="-11.500" y="-11.500" width="23" height="23" rx="4" fill="${c}"/>`,
    (c: string) => `<path d="M0-15 14 10H-14Z" fill="${c}" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>`,
    (c: string) => `<circle r="10" fill="none" stroke="${c}" stroke-width="7"/>`,
    (c: string) => `<path d="M0 12C-22-2-12-16 0-6 12-16 22-2 0 12Z" fill="${c}"/>`,
  ]
  const ring = (n: number, r: number, turn: string, delay: number, off: number) =>
    `<g transform="translate(200 160)"><g class="${turn}">${Array.from({ length: n }, (_, i) => `<g transform="rotate(${(i * 360) / n}) translate(0 ${-r})"><g class="party-bloom party-d${delay}">${one[(i + off) % one.length](COLOURS[(i + off) % COLOURS.length])}</g></g>`).join('')}</g></g>`
  return (
    ring(6, 66, 'party-turn', 1, 0) +
    ring(10, 106, 'party-turn-back', 2, 2) +
    ring(15, 146, 'party-turn', 3, 1) +
    `<g transform="translate(200 160)"><path class="party-star" d="M0-42 12.300-16.900 40-13 20 6.500 24.700 34 0 21-24.700 34-20 6.500-40-13-12.300-16.900Z" fill="#ffc531" stroke="#ffc531" stroke-width="8" stroke-linejoin="round"/><path class="party-star party-d2" d="M-13 1-3 11 15-9" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`
  )
}

const SCENES: Record<Exclude<Party, 'confetti' | 'fireworks'>, { say: string[]; art: () => string }> = {
  frog: { say: ['YOU DID IT!', 'HOPPY READING!', 'RIBBIT-ING STUFF!'], art: () => FROG },
  critters: { say: ['yay… you did it!', 'so proud of you!', 'good job today!'], art: () => CRITTERS },
  jeepney: { say: ['PETMALU, LODI!', 'ANG LUPET MO!', 'ARANGKADA!'], art: () => JEEPNEY },
  videoke: { say: ['ANG GALING!', 'BIRIT, BES!'], art: () => VIDEOKE },
  capybara: { say: ['goal met. now soak.', 'ok, very nice.', 'no rush. you did it.'], art: () => CAPYBARA },
  shapes: { say: ['GOAL!', 'NAILED IT!', 'ALL DONE!'], art: shapes },
}

function onStage(party: keyof typeof SCENES) {
  const { say, art } = SCENES[party]
  const stage = document.createElement('div')
  stage.classList.add('party-stage')
  const words = document.createElement('div')
  words.className = 'party-words'
  // each letter lands by itself, and words never break in the middle
  let n = 0
  for (const w of any(say).split(' ')) {
    const word = document.createElement('span')
    for (const c of w) {
      const letter = document.createElement('i')
      letter.textContent = c
      letter.style.animationDelay = `${180 + n * 38}ms`
      letter.style.color = COLOURS[n++ % COLOURS.length]
      word.append(letter)
    }
    words.append(word)
  }
  const scene = document.createElement('div')
  scene.className = 'party-scene'
  // our own drawings above, nothing from a book
  scene.innerHTML = `<svg viewBox="0 0 ${party === 'jeepney' ? 420 : 400} ${party === 'shapes' ? 320 : 290}">${art()}</svg>`
  stage.append(words, scene)
  layer(party, stage)

  const score = scene.querySelector('[data-score]')
  if (score) {
    const start = performance.now()
    const roll = (now: number) => {
      const t = Math.min(1, (now - start - 350) / 1300)
      score.textContent = String(t < 1 ? Math.max(0, Math.round(100 * t ** 0.6)) : 100)
      if (t < 1) requestAnimationFrame(roll)
      else score.classList.add('party-hit')
    }
    requestAnimationFrame(roll)
  }
  return new Promise<void>(done => {
    setTimeout(() => {
      stage.remove()
      done()
    }, SCENE_MS)
  })
}
