import type { Chapter, ParsedBook } from '@/lib/types'
import { extractChapter, loadImages } from './epub'
import { yieldToBrowser } from './html'
import { thumbnailsFromBlob } from './images'
import { readMobi } from './palm'

type Progress = (done: number, total: number) => void

function imageType(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif'
  return ''
}

/** Where chapters start, as byte positions, with their titles (still as bytes and markup) where the contents page gives them. */
function cuts(raw: string, kf8: boolean) {
  const starts = new Map<number, string | undefined>([[0, undefined]])
  if (kf8) {
    for (const m of raw.matchAll(/<html[\s>]/gi)) starts.set(m.index, undefined)
    return starts
  }
  for (const m of raw.matchAll(/<\s*mbp:pagebreak[^>]*>/gi)) starts.set(m.index + m[0].length, undefined)
  // the contents page links to positions in the text
  const toc = /<reference[^>]*type="?toc"?[^>]*filepos="?0*(\d+)/i.exec(raw) ?? /<reference[^>]*filepos="?0*(\d+)[^>]*type="?toc/i.exec(raw)
  if (toc) {
    const from = Number(toc[1])
    const end = [...starts.keys()].filter(s => s > from).sort((a, b) => a - b)[0] ?? raw.length
    const page = raw.slice(from, Math.min(end, from + 500_000))
    for (const m of page.matchAll(/<a\b[^>]*filepos="?0*(\d+)[^>]*>([\s\S]{0,500}?)<\/a>/gi)) {
      const [at, title] = [Number(m[1]), m[2]]
      // where a tag starts, so no word or tag is cut in two
      if (at > 0 && at < raw.length && raw[at] === '<') starts.set(at, starts.get(at) ?? title)
    }
  }
  return starts
}

const plain = (html: string) =>
  (new DOMParser().parseFromString(html.replace(/<br[^>]*>/gi, ' '), 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim()

/** A book without chapter marks: its headings make the chapters. */
function splitAtHeadings(ch: Chapter): Chapter[] {
  if (ch.blocks.filter(b => b.k === 'h').length < 2) return [ch]
  const out: Chapter[] = [{ title: ch.title, blocks: [] }]
  for (const b of ch.blocks) {
    if (b.k !== 'h') out[out.length - 1].blocks.push(b)
    else out.push({ title: plain(b.html), blocks: [] })
  }
  return out.filter(c => c.blocks.length)
}

export async function parseMobi(file: File, onProgress?: Progress): Promise<ParsedBook> {
  const book = readMobi(new Uint8Array(await file.arrayBuffer()))
  // one character per byte, so positions stay byte positions
  let raw = ''
  for (let i = 0; i < book.text.length; i += 8192) raw += String.fromCharCode(...book.text.subarray(i, i + 8192))
  const decoder = new TextDecoder(book.encoding)

  const starts = [...cuts(raw, book.kf8)].sort(([a], [b]) => a - b)
  let chapters: Chapter[] = []
  // pictures are named by record number
  const cover = book.cover ? `rec${book.cover}` : ''
  for (const [i, [from, title]] of starts.entries()) {
    const html = decoder
      .decode(book.text.subarray(from, starts[i + 1]?.[0] ?? book.text.length))
      .replace(/<\s*\/?\s*mbp:pagebreak[^>]*>/gi, '')
      .replace(/\brecindex="?0*(\d+)"?/gi, 'src="rec$1"')
      .replace(/kindle:embed:([0-9A-V]+)[^"'\s>]*/gi, (_, n: string) => `rec${parseInt(n, 32)}`)
    const ch = extractChapter(html, '', title && plain(decoder.decode(Uint8Array.from(title, c => c.charCodeAt(0)))), cover, true)
    if (ch) chapters.push(ch)
    if (i % 6 === 0) {
      onProgress?.(i + 1, starts.length)
      await yieldToBrowser()
    }
  }
  if (chapters.length === 1) chapters = splitAtHeadings(chapters[0])
  chapters.forEach((c, i) => (c.title ||= `Section ${i + 1}`))

  const picture = (path: string) => {
    const b = book.picture(Number(/^rec(\d+)$/.exec(path)?.[1] ?? 0))
    return b && imageType(b) ? b : null
  }
  const images = await loadImages(chapters, path => {
    const b = picture(path)
    return b && { type: imageType(b), async: async () => b.slice().buffer }
  })
  const kept = chapters.filter(c => c.blocks.length)
  if (!kept.length) throw new Error('No readable text found in this book.')

  const art = cover ? picture(cover) : null
  const thumbs = art
    ? await thumbnailsFromBlob(new Blob([art.slice()], { type: imageType(art) })).catch(() => null)
    : null
  return {
    title: book.title || file.name.replace(/\.\w+$/, ''),
    author: book.author || 'Unknown author',
    cover: thumbs?.cover ?? null,
    avatar: thumbs?.avatar ?? null,
    chapters: kept,
    images,
  }
}
