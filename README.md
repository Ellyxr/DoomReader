# DoomReader

Read EPUB, PDF, MOBI and TXT books as an X-style scrolling feed. Each chapter becomes a thread of posts, with the book's pictures
attached like tweet media. You can like and bookmark passages, reply with notes, quote highlighted lines, search the
book and have it read aloud, and the app remembers your place. It's an installable PWA that works offline. Books
stay on your device, unless you turn on the Google Drive backup.

## Stack

React 19 + TypeScript, Vite, Tailwind CSS v4 and shadcn/ui (Radix). EPUBs are parsed with JSZip, PDFs with pdf.js.
Storage is IndexedDB (via `idb`), and `vite-plugin-pwa` provides the service worker and manifest.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve the production build (needed to test the service worker)
npm run icons      # regenerate app icons from public/favicon.svg
```

## How it works

- **Library** (`src/pages/Library.tsx`): every imported book with its cover, progress and last-opened time, plus
  search, delete, storage usage, a "Protect" button (`navigator.storage.persist()`) and backup / restore.
- **Reader** (`src/pages/Reader.tsx`): the feed, with the Reading, Chapters, Saved and Notes tabs. Press `j`/`k` to
  move between posts and `/` to search.
  - **Notes**: the reply button writes a note on a post.
  - **Quotes** (`src/hooks/useSentenceSelect.ts`, `src/lib/highlight.ts`): on a phone, hold a sentence to select it,
    keep holding and drag to grow the selection sentence by sentence (the page holds still, and scrolls when the finger
    nears the top or bottom), or tap another sentence to extend to it. With a mouse, select text as usual. A bar at the
    bottom then offers Save quote, Add note and Copy. Saved quotes are highlighted in the text; tap a highlight (or
    "Add a note" on the Notes tab, or the toast after saving) to add or edit its note. The browser's own long-press
    selection is turned off inside post text on touch screens, since it works word by word with small handles.
  - Notes and quotes are anchored to a segment, so they stay put when the post length changes.
  - **Search** (`searchBook` in `src/lib/feed.ts`): case- and accent-insensitive; a result opens the feed at that post.
  - **Read aloud** (`src/hooks/useSpeech.ts`): the headphones button reads the feed with the browser's own voices (Web
    Speech API, so it's free and works offline with the device's voices), scrolling along post by post, at 0.8× to 2×.
- **Pictures** (`src/components/PostMedia.tsx`): EPUB images become post media laid out like X (one picture keeps its
  shape within limits, two to four share a grid), and tapping opens them full screen. They're stored as blobs in their
  own IndexedDB store; oversized ones are shrunk to 1600px on import, and tiny ornaments and the cover are skipped.
  Books imported before pictures were supported need to be deleted and added again to get them.
- **Backup** (`src/lib/backup.ts`): one `.zip` with every book's text, pictures, place, likes, bookmarks and notes.
  Restoring adds missing books; for a book already here it keeps this device's place and combines marks and notes.
- **Google Drive backup** (`src/lib/drive/`): optional. Once connected it runs by itself: when the app opens, after changes,
  when the app is put away and when the connection returns.
  - Each book has three files in a DoomReader folder: the original file, a `.doomreader.zip` in the backup format
    above, and a small `.place.json` with the place, likes, bookmarks and notes. The first two are sent once.
  - The original is kept on the device only until Drive has it. Without Drive it stays, so it can be sent if Drive is
    connected later. Books added before originals were kept get theirs when the same file is added again. Downloaded
    backups don't include originals.
  - One `Settings.json` holds the settings, reading streak, shortcuts, daily goal and finished books (`settings.ts`). All but the settings stay the
    same on every device; settings are only taken from Drive when a device first connects. Custom fonts aren't backed up.
  - A book missing from a device is restored from Drive, never deleted there. Only deleting a book in the app moves its
    Drive copy to the trash, once the time to undo it is over; other devices that have it keep it.
  - Changes made on two devices are merged against what they last agreed on (`place.ts`). A place from Drive is never
    applied while that book is open (`lock.ts`).
- **Importing** (`src/components/Importer.tsx`): the + button, drag and drop anywhere, and the OS "Open with" menu
  once installed (desktop Chromium, via the manifest's `file_handlers`). Books are identified by a SHA-256 of the file,
  so adding the same file twice opens the existing copy.
- **Parsers** (`src/lib/parse/`):
  - EPUB: walks the spine and uses the TOC for chapter titles.
  - MOBI (`palm.ts`, `mobi.ts`): both the older format and KF8 (AZW3), read without any library. Files with DRM are
    refused.
  - TXT: finds the encoding, joins wrapped lines, and makes chapters from lines like "Chapter 4", or parts of even length.
  - PDF: rebuilds lines and paragraphs from positioned text, strips running headers, footers and page numbers, and
    rejoins hyphenated words. Chapters come from the PDF outline, then from large headings, then from 10-page groups.
    Scanned (image-only) PDFs are rejected, since they have no text to extract.
- **Feed** (`src/lib/feed.ts`): splits chapters into segments and groups them into posts of the chosen length.
- **Settings** (`src/hooks/prefs.ts`): theme (light, sepia, dark or automatic), paper texture, post length, text size, line spacing and typeface. They are
  saved in `localStorage`.

## Storage

Everything is stored in the browser's IndexedDB for this site. Nothing is uploaded unless Google Drive is connected,
and then books go straight from the browser to the reader's own Drive. The library lasts until the user clears the site's data. Once protected storage is granted (Chrome grants it
automatically for installed apps), the browser won't evict it to free space. Without Google Drive, a
backup file is how you move a library to another device.

## Security

Book files and backups are untrusted input, and post text is rendered as HTML, so:

- Parsers keep only text plus `<em>`, `<strong>` and `<br>`; scripts, links, iframes and event handlers never reach the
  page. Pictures come only from inside the book file (remote and `data:` URLs are ignored) and are shown with `<img>`.
- Restoring a backup type-checks every field and runs all markup back through the same filter (`safeInline` in
  `src/lib/parse/html.ts`), rejects odd book ids, and accepts covers only as `data:image/...` URLs.
- Size limits: 300 MB per book, 20 MB per picture, 600 pictures per book, 1 GB per backup. pdf.js runs without
  WebAssembly and with a cap on image size.
- `vercel.json` sends a strict Content-Security-Policy (no inline or third-party scripts, no framing, network
  requests only to Google Drive and the shortcut icon service) plus `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP and HSTS. The theme
  script lives in `public/theme.js` rather than inline so the policy can forbid inline scripts. `npm run preview`
  sends the same headers, so test there after changing anything that loads resources.

- Google sign-in (`api/auth/[action].js`) asks for `drive.file` only, so the app sees just the files it made. The renewal
  token is kept in an encrypted, `HttpOnly` cookie and nowhere else.

## Deploying

`npm run build` outputs a static site. Routes use the URL hash (`#/read/:id`), so any static host works without
rewrite rules: Netlify, Vercel, Cloudflare Pages or GitHub Pages. For GitHub Pages under `/<repo>/`, set
`base: '/<repo>/'` in `vite.config.ts`. A PWA must be served over HTTPS (`localhost` is fine for development).
On Vercel, import the repo and keep the detected Vite defaults; the security headers come from `vercel.json`. Other
hosts need the same headers set in their own config (for example `_headers` on Netlify or Cloudflare Pages).

The Google Drive backup needs the function in `api/`, so it works on Vercel but not on a purely static host. Create an
OAuth client (type "Web application") in a Google Cloud project with the Drive API on, add
`https://<your site>/api/auth/callback` as a redirect URI, and set these in Vercel:

| Variable | Value |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From the OAuth client |
| `SESSION_SECRET` | A random string of 32 characters or more. Changing it signs everyone out. |

Each address the app runs at, preview deployments included, needs its own redirect URI. `npm run dev` doesn't run the
function; use `vercel dev` to try signing in locally.
