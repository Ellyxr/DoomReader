import type { Block, Chapter, ParsedBook } from '@/lib/types'
import { esc } from './html'

/** Text without chapters is cut into parts of about this many characters (some ten minutes). */
const PART = 13_000

function decode(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    return new TextDecoder('windows-1252').decode(b) // older files
  }
}

const HEADING =
  /^(?:(?:chapter|part|book|volume|letter|canto|act|scene|section|stave)\s+(?:[ivxlcdm]+|\d+|the\s+\w+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty\S*|thirty\S*|forty\S*|fifty\S*)\b|(?:prologue|epilogue|preface|foreword|introduction|afterword|conclusion|appendix)\b)/i

/** A chapter's title, if this paragraph is one: a short line or two starting like "Chapter 4" or "Epilogue". */
function headingOf(lines: string[]) {
  if (lines.length > 2 || !HEADING.test(lines[0]) || lines.some(l => l.length > 70)) return null
  // "Part of the trouble was…" and "Chapter 4 was long." are sentences
  const [first, second] = lines.map(l => l.replace(/[\s.:\]—–-]+$/, ''))
  if (/[.!?,;]["”’]?$/.test(lines[0]) && first.split(/\s+/).length > 6) return null
  return second ? `${first}: ${second}` : first
}

/** Paragraphs as their lines, whether they are set apart by blank lines, indents or nothing but line ends. */
function paragraphs(text: string): string[][] {
  const lines = text.split('\n')
  const full = lines.filter(l => l.trim())
  const blocks = text.split(/\n\s*\n/).map(p => p.split('\n').filter(l => l.trim()))
  if (blocks.length > full.length / 30) return blocks.filter(p => p.length)
  const wrapped = full.filter(l => l.length > 50 && l.length < 100).length > full.length * 0.6
  if (!wrapped) return full.map(l => [l])
  const out: string[][] = []
  const width = Math.max(...full.slice(0, 500).map(l => l.length))
  let last = ''
  for (const l of lines) {
    const fresh = !l.trim() || !last || /^\s{2,}|^\t/.test(l) || last.length < width * 0.65
    if (l.trim()) {
      if (fresh) out.push([l])
      else out[out.length - 1].push(l)
    }
    last = l.trimEnd()
  }
  return out
}

export async function parseTxt(file: File): Promise<ParsedBook> {
  let text = decode(new Uint8Array(await file.arrayBuffer()))
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n\n')
  // a binary file with the wrong name
  if (text.slice(0, 4000).includes('\0')) throw new Error(`${file.name} is not a text file.`)

  // Project Gutenberg files name the book at the top, and wrap it in their licence
  const start = /^\*\*\* ?START OF .*$/m.exec(text)
  const top = text.slice(0, start?.index ?? 0)
  const field = (n: string) => new RegExp(`^${n}: *(.+)$`, 'm').exec(top)?.[1].trim()
  if (start) text = text.slice(start.index + start[0].length)
  const end = /^\*\*\* ?END OF /m.exec(text)
  if (end) text = text.slice(0, end.index)

  const chapters: Chapter[] = []
  let cur: Chapter = { title: '', blocks: [] }
  const close = () => {
    const chars = cur.blocks.reduce((n, b) => n + b.html.length, 0)
    if (chars >= 40) chapters.push(cur)
  }
  for (const lines of paragraphs(text)) {
    const own = lines.map(l => l.trim())
    const title = headingOf(own)
    if (title) {
      close()
      cur = { title, blocks: [] }
      continue
    }
    // short lines are verse or a list: keep them as lines
    const verse = own.length > 1 && own.reduce((n, l) => n + l.length, 0) / own.length < 45
    const html = esc(own.join(verse ? '\n' : ' '))
      .replace(/(^|[^\w])_([^_]{1,300})_(?!\w)/g, '$1<em>$2</em>')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/\n/g, '<br>')
    if (/[\p{L}\p{N}]/u.test(html.replace(/<[^>]+>/g, ''))) cur.blocks.push({ k: 'p', html })
  }
  close()
  if (!chapters.length) throw new Error('There is no text in that file.')

  const title = field('Title') ?? file.name.replace(/\.\w+$/, '').replace(/_/g, ' ').trim()
  const untitled = chapters.length === 1 && !chapters[0].title
  const parts = untitled ? inParts(chapters[0].blocks) : chapters
  parts.forEach((c, i) => (c.title ||= parts.length === 1 ? title : i ? `Part ${i + 1}` : 'Opening'))
  return { title, author: field('Author') ?? 'Unknown author', cover: null, avatar: null, chapters: parts }
}

function inParts(blocks: Block[]): Chapter[] {
  const out: Chapter[] = []
  let size = Infinity
  for (const b of blocks) {
    if (size >= PART) {
      out.push({ title: `Part ${out.length + 1}`, blocks: [] })
      size = 0
    }
    out[out.length - 1].blocks.push(b)
    size += b.html.length
  }
  // a single part takes the book's title
  if (out.length === 1) out[0].title = ''
  return out
}
