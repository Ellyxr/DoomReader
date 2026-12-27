# DoomReader: features and files

What the app does and where each part lives. **Update this file with every change** (see [Keeping this up to date](#keeping-this-up-to-date)). Setup, security and deployment details are in [README.md](README.md).

- **Live app:** https://doomreader-nine.vercel.app
- **Stack:** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, IndexedDB, one Vercel function for Google sign-in
- **Last updated:** 2026-12-27

## Features

### Library

| Feature | How it works | Main files |
|---|---|---|
| Add books | **+** button, drag and drop, or "Open with" on desktop once installed. EPUB and PDF, up to 300 MB. Adding the same file again keeps the existing copy | `components/Importer`, `lib/library`, `lib/parse/` |
| Share to DoomReader | On Android with the app installed: Share a book from Files or Downloads and pick DoomReader | `lib/shared`, `public/share-sw.js`, `share_target` in `vite.config.ts` |
| Home tab | The current post of each book in progress. Tap to expand, tap again or hold to open | `components/Home`, `lib/morph` |
| Library tab | Every book with cover, progress and time left, grouped as Reading, Unread and Finished. Search and sorting (recent, title, author, progress) appear from 4 books up | `pages/Library`, `lib/shelves` |
| Finished books | Marked on reaching the end, or from the book's menu. The list is kept apart from the books, so the count outlives a deleted book | `lib/finished` |
| Book menu (⋯) | Rename, mark as finished or not, continue on another device, download original file, delete. Deleting asks first, then offers Undo for 8 seconds | `pages/Library`, `lib/removeBook` |
| Reading streak | A day counts after 5 new posts. Optional number on the app icon | `lib/streak` |
| Reading stats | Tap the streak: average posts a day, the last 30 days, books finished, and time left in each book being read | `components/StatsSheet`, `lib/streak` (`statsOf`) |
| Shortcut links | Up to 3 floating links to other sites. Hold one to edit it | `components/Shortcuts`, `lib/shortcuts` |

### Reader

| Feature | How it works | Main files |
|---|---|---|
| Feed | Each chapter is a thread of posts. Short, medium or long posts | `pages/Reader`, `lib/feed`, `components/PostCard` |
| Pictures | Shown like post media; tap for full screen | `components/PostMedia`, `lib/parse/images` |
| Header | Progress, minutes left in the chapter, chapter title. Time left in the book is on the Chapters tab | `pages/Reader` |
| Tabs | Reading, Chapters, Saved, Notes. Tapping Reading again goes to the top of the chapter | `pages/Reader` |
| Search | Ignores case and accents. `/` opens it | `lib/feed` (`searchBook`) |
| Likes, bookmarks | Collected on the Saved tab | `pages/Reader` |
| Notes and quotes | Reply to a post, or hold a word and drag to quote. Notes can be reordered | `hooks/useSentenceSelect`, `lib/highlight`, `lib/notes`, `components/NoteComposer` |
| Highlight colours | Five muted shades for quotes: sand, stone, sage, slate and clay. The last one used is remembered; change one later by tapping the highlight | `lib/highlightColors`, `components/HighlightPicker`, `.hl-…` in `index.css` |
| Share quote | A passage as a picture for X, Facebook, Instagram or Threads, in light, sepia or dark | `components/QuoteCardSheet`, `lib/quoteCard` |
| Read aloud | The device's own voices, 0.8× to 2×, with a full-screen listening mode. The feed, saved place and streak follow the voice | `hooks/useSpeech`, `components/Podcast` |
| Sleep timer | Moon button in listening mode: 10 to 60 minutes, or the end of the chapter. The sentence being read is finished first | `components/SleepTimer`, `hooks/useSpeech` (`stopAt`) |
| Auto-scroll | Next post every 1, 3 or 6 seconds, or a steady glide | `hooks/useAutoScroll` |
| Word meanings | Hold a word. English only, works offline once downloaded | `components/WordTip`, `lib/dictionary` |
| Links in books | Ask before leaving the app | `components/LinkSheet`, `lib/links` |
| Appearance | Light, sepia, dark or automatic theme, paper texture, text size, line spacing, sans, serif or an uploaded font | `components/SettingsPopover`, `hooks/prefs`, `lib/fonts` |

### Keeping books safe

| Feature | How it works | Main files |
|---|---|---|
| Google Drive backup | Automatic once connected. Saves the original file, a readable copy, and place, likes, bookmarks and notes. Restores on any device after signing in | `lib/drive/`, `components/StoragePanel`, `api/auth/[action].js` |
| Settings, streak, shortcuts and finished books | Part of the Drive backup. The streak, shortcuts and finished books stay the same on every device. Settings only return on a new or cleared device; after that each device keeps its own | `lib/drive/settings` |
| Backup file | Download or restore the library as one `.zip`, from the ⋯ menu at the top. Doesn't include original files, settings, the streak, shortcuts or finished books | `lib/backup` |
| Protected storage | Asks the browser not to clear the library when space runs low | `lib/db`, `components/StoragePanel` |
| Continue on another device | A QR code or link that carries the place and, optionally, notes | `lib/sync`, `components/SyncDialog`, `components/ScanDialog`, `pages/Sync` |

**Not backed up:** uploaded fonts.

### Installed app

Works offline, offers updates with a Reload prompt, has app icon shortcuts (Continue reading, Scan a sync code), and Windows 11 widgets for the streak, current book and next post (`lib/widgets`, `public/widgets-sw.js`).

## Files

| Path | What's there |
|---|---|
| `src/App.tsx`, `src/main.tsx` | Startup and routes |
| `src/pages/` | The three screens: Library (with Home), Reader, Sync |
| `src/components/` | Dialogs, sheets and cards. `ui/` holds the basic shadcn/ui parts |
| `src/hooks/` | Settings, speech, selection, auto-scroll, reordering, install button, browser tab title |
| `src/lib/` | Everything that isn't interface |
| `src/lib/db.ts` | The library in IndexedDB. All reading and writing of books goes through it |
| `src/lib/parse/` | Turns EPUB and PDF files into chapters. `html.ts` makes book text safe to show |
| `src/lib/drive/api.ts` | Calls to Google Drive |
| `src/lib/drive/engine.ts` | One backup pass: deletes, restores, uploads |
| `src/lib/drive/place.ts` | Merges places and notes from two devices |
| `src/lib/drive/settings.ts` | Packs, checks and merges settings, streak, shortcuts and finished books |
| `src/lib/drive/records.ts` | What this device remembers about Drive, and originals waiting to upload |
| `src/lib/drive/cloud.ts` | When backups run, and the status shown |
| `src/lib/drive/lock.ts` | Stops a backup from changing a book that is open |
| `api/auth/[action].js` | Google sign-in, the only code that runs on a server |
| `public/theme.js` | Sets the theme before the page draws. Keep in step with `hooks/prefs.ts` |
| `public/share-sw.js` | Receives books shared from other Android apps. Keep in step with `lib/shared.ts` |
| `public/widgets*` | Windows widgets. Keep the streak logic in step with `lib/streak.ts` |
| `scripts/build-dict.mjs` | Builds the offline dictionary |
| `vite.config.ts`, `vercel.json` | Build, app manifest, offline cache; security headers |

## Interface rules

- A clear label comes first. Add a second line only for something the reader can't guess: a consequence, a status or a hidden gesture.
- Say it once. No heading that repeats the placeholder, no two buttons for one action on a screen.
- Text about storage must be true with Google Drive both on and off.
- Nothing floats over the text while reading, except controls the reader turned on.
- Icon-only buttons need an `aria-label`. When a visible description is removed from a dialog, keep it for screen readers with `sr-only`.

## Known issues

- Building on Windows from a lowercase path (`c:\...`) bundles React twice and gives a blank page. Build from `C:\...`.
- The repo has no automated tests.
- Don't name a CSS class after a Tailwind utility. `sepia` is one (a filter over the whole page), so the theme's class is `theme-sepia`.

## Ideas

1. Lighter posts: show the book's name and picture once per thread, not on every post
2. Separate themes for day and night, switching with the phone
3. Export notes and quotes
4. Search across all books
5. Add automated tests to the repo

## Changes

### 2026-12-27
- **Listening keeps your place.** The feed, saved progress and streak now follow podcast mode, and reading aloud from another tab or with the screen off.
- **Library groups and sorting:** Reading, Unread and Finished, sorted by recent, title, author or progress.
- **Reading stats**, opened from the streak. Time left also shows on library rows and the reader's Chapters tab.
- **Books can be finished.** Saved progress used to stop just short of 100%, so finished books never left Home.
- **Settings, streak and shortcuts** are now in the Google Drive backup.
- **Undo** after deleting a book. The Drive copy is only moved to the trash once Undo is no longer offered.
- **Sleep timer** for read aloud.
- **Highlight colours** for quotes, in muted shades. The bright yellow is gone; existing quotes are now sand.
- **Reading comfort:** sepia theme, line spacing and an optional paper texture. The header shows minutes left in the chapter.
- **Share to DoomReader** from other Android apps.
- **Share quote** replaces "Image" and "Share as image". The picture no longer covers the size buttons, and there is a sepia card.
- Opening a file or an icon shortcut while the app is already open now goes to it.
- **Simpler interface:** removed captions that repeated their button or setting. Three storage cards became one panel. Backup file actions are now only in the ⋯ menu. The **+** button no longer covers the text in the reader. An empty library offers to restore from Google Drive.
- **Corrected text:** the note box no longer says notes stay on the device, and "Quote sentence" is now "Quote", since it selects one word.
- **Google Drive backup**, including original files and "Download original file".
- Added this file.

## Keeping this up to date

With every change to the app, in the same commit:
1. Update the feature and file tables if what they say has changed.
2. Add a line under **Changes**, with the newest date first, and set **Last updated**.
3. Remove finished items from **Ideas** and fixed ones from **Known issues**.
