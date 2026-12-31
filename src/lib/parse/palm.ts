/**
 * Reads the container of a MOBI file (a Palm database) and unpacks its text. Works on bytes only and imports nothing,
 * so it can be tested on its own; lib/parse/mobi turns the result into chapters. The file is untrusted: every offset is
 * checked by slicing, and the text it may unpack to is capped.
 */

const MAX_TEXT = 100 * 1024 * 1024
const NONE = 0xffffffff

export interface Mobi {
  title: string
  author: string
  /** The whole text as bytes, because links inside it are byte positions. */
  text: Uint8Array
  encoding: string
  /** The newer format (KF8, also .azw3), whose text is a run of small web pages. */
  kf8: boolean
  /** Record of picture `n`, counted from 1. */
  picture: (n: number) => Uint8Array | null
  /** The cover's picture number, or 0. */
  cover: number
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const u32 = (b: Uint8Array, at: number) => (at + 4 <= b.length ? view(b).getUint32(at) : 0)
const u16 = (b: Uint8Array, at: number) => (at + 2 <= b.length ? view(b).getUint16(at) : 0)
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

export const isMobi = (head: Uint8Array) => ascii(head, 60, 8) === 'BOOKMOBI'

/** A growing byte buffer. */
class Out {
  buf = new Uint8Array(1 << 16)
  len = 0
  room(n: number) {
    if (this.len + n > MAX_TEXT) throw new Error('That book is too big to open.')
    if (this.len + n <= this.buf.length) return
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.len + n))
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }
  push(b: number) {
    this.room(1)
    this.buf[this.len++] = b
  }
  add(b: Uint8Array) {
    this.room(b.length)
    this.buf.set(b, this.len)
    this.len += b.length
  }
  done = () => this.buf.slice(0, this.len)
}

/** PalmDOC compression: literals, a space joined to a letter, and copies of what came shortly before. */
function palmDoc(d: Uint8Array): Uint8Array {
  const out = new Out()
  for (let i = 0; i < d.length; ) {
    const c = d[i++]
    if (c >= 1 && c <= 8) {
      out.add(d.subarray(i, i + c))
      i += c
    } else if (c < 0x80) out.push(c)
    else if (c >= 0xc0) {
      out.push(0x20)
      out.push(c ^ 0x80)
    } else {
      const m = (c << 8) | (d[i++] ?? 0)
      const dist = (m >> 3) & 0x7ff
      if (!dist || dist > out.len) continue
      for (let n = (m & 7) + 3; n > 0; n--) out.push(out.buf[out.len - dist])
    }
  }
  return out.done()
}

/** HUFF/CDIC compression: Huffman codes that stand for phrases, which may be compressed themselves. */
function huffCdic(huff: Uint8Array, cdics: Uint8Array[]): (d: Uint8Array) => Uint8Array {
  if (ascii(huff, 0, 4) !== 'HUFF') throw new Error('This MOBI file is damaged.')
  const [at1, at2] = [u32(huff, 8), u32(huff, 12)]
  const top = (code: number, len: number) => (code + 1) * 2 ** (32 - len) - 1
  const quick = Array.from({ length: 256 }, (_, i) => {
    const v = u32(huff, at1 + i * 4)
    const len = v & 0x1f
    return { len, whole: !!(v & 0x80), max: top(v >>> 8, len) }
  })
  const min: number[] = [0]
  const max: number[] = [0]
  for (let len = 1; len <= 32; len++) {
    min[len] = u32(huff, at2 + (len - 1) * 8) * 2 ** (32 - len)
    max[len] = top(u32(huff, at2 + (len - 1) * 8 + 4), len)
  }
  const phrases: { bytes: Uint8Array; plain: boolean }[] = []
  for (const c of cdics) {
    if (ascii(c, 0, 4) !== 'CDIC') throw new Error('This MOBI file is damaged.')
    const n = Math.min(2 ** Math.min(16, u32(c, 12)), u32(c, 8) - phrases.length)
    for (let i = 0; i < n; i++) {
      const at = 16 + u16(c, 16 + i * 2)
      const len = u16(c, at)
      phrases.push({ bytes: c.subarray(at + 2, at + 2 + (len & 0x7fff)), plain: !!(len & 0x8000) })
    }
  }

  const unpack = (d: Uint8Array, depth: number): Uint8Array => {
    const out = new Out()
    if (depth > 32) return out.done()
    const bits = d.length * 8
    for (let pos = 0; pos < bits; ) {
      // the next 32 bits, wherever they start
      const p = pos >> 3
      let v = 0
      for (let k = 0; k < 5; k++) v = v * 256 + (d[p + k] ?? 0)
      const code = Math.floor(v / 2 ** (8 - (pos & 7))) % 2 ** 32
      const q = quick[code >>> 24]
      let len = q.len
      let hi = q.max
      if (!q.whole) {
        while (len < 32 && (len < 1 || code < min[len])) len++
        hi = max[len]
      }
      if (len < 1) break
      pos += len
      if (pos > bits) break
      const ph = phrases[Math.floor((hi - code) / 2 ** (32 - len))]
      if (!ph) continue
      if (!ph.plain) {
        const packed = ph.bytes
        ph.bytes = new Uint8Array() // a phrase that contains itself ends here
        ph.plain = true
        ph.bytes = unpack(packed, depth + 1)
      }
      out.add(ph.bytes)
    }
    return out.done()
  }
  return d => unpack(d, 0)
}

/** How many bytes at the end of a text record aren't text. */
function trailing(d: Uint8Array, flags: number) {
  let n = 0
  for (let f = flags >> 1; f; f >>= 1)
    if (f & 1) {
      let size = 0
      for (const v of d.subarray(Math.max(0, d.length - n - 4), d.length - n)) size = v & 0x80 ? v & 0x7f : (size << 7) | (v & 0x7f)
      n += size
    }
  if (flags & 1) n += ((d[d.length - n - 1] ?? 0) & 3) + 1
  return Math.min(n, d.length)
}

export function readMobi(file: Uint8Array): Mobi {
  if (!isMobi(file)) throw new Error('That file is not a valid MOBI book.')
  const count = u16(file, 76)
  const at = (i: number) => (i < count ? u32(file, 78 + i * 8) : file.length)
  const record = (i: number) => (i >= 0 && i < count ? file.subarray(at(i), at(i + 1)) : new Uint8Array())

  const head = record(0)
  if (u16(head, 12)) throw new Error('This book is protected (DRM), so it cannot be opened.')
  const compression = u16(head, 0)
  const hasHeader = ascii(head, 16, 4) === 'MOBI'
  const headLen = hasHeader ? u32(head, 20) : 0
  const encoding = u32(head, 28) === 65001 ? 'utf-8' : 'windows-1252'
  const kf8 = u32(head, 36) >= 8
  const flags = headLen >= 228 ? u16(head, 242) : 0
  const decode = (b: Uint8Array) => new TextDecoder(encoding).decode(b).replace(/\0/g, '').replace(/\s+/g, ' ').trim()

  let unpack: (d: Uint8Array) => Uint8Array
  if (compression === 1) unpack = d => d
  else if (compression === 2) unpack = palmDoc
  else if (compression === 17480) {
    const [first, n] = [u32(head, 112), Math.min(u32(head, 116), count)]
    unpack = huffCdic(record(first), Array.from({ length: Math.max(0, n - 1) }, (_, i) => record(first + 1 + i)))
  } else throw new Error('This kind of MOBI file is not supported.')

  const out = new Out()
  for (let i = 1; i <= u16(head, 8); i++) {
    const r = record(i)
    out.add(unpack(r.subarray(0, r.length - trailing(r, flags))))
  }
  let text = out.done()
  // KF8 keeps styles and drawings after the pages; the first entry of its FDST record says where the pages end
  const fdst = kf8 ? record(u32(head, 192)) : new Uint8Array()
  if (ascii(fdst, 0, 4) === 'FDST' && u32(fdst, 8) > 1) text = text.subarray(u32(fdst, 12), u32(fdst, 16))

  // EXTH: title, author and cover
  const exth = new Map<number, Uint8Array>()
  if (hasHeader && u32(head, 128) & 0x40) {
    let p = 16 + headLen
    if (ascii(head, p, 4) === 'EXTH') {
      const n = Math.min(u32(head, p + 8), 1000)
      p += 12
      for (let i = 0; i < n; i++) {
        const [type, len] = [u32(head, p), u32(head, p + 4)]
        if (len < 8) break
        if (!exth.has(type)) exth.set(type, head.subarray(p + 8, p + len))
        p += len
      }
    }
  }
  const field = (type: number) => decode(exth.get(type) ?? new Uint8Array())
  const firstPicture = hasHeader ? u32(head, 108) : NONE
  const coverAt = exth.has(201) ? u32(exth.get(201)!, 0) : NONE
  return {
    title: field(503) || (hasHeader ? decode(head.subarray(u32(head, 84), u32(head, 84) + u32(head, 88))) : ''),
    author: field(100),
    text,
    encoding,
    kf8,
    picture: n => {
      const r = firstPicture === NONE || n < 1 ? new Uint8Array() : record(firstPicture + n - 1)
      return r.length ? r : null
    },
    cover: coverAt === NONE ? 0 : coverAt + 1,
  }
}
