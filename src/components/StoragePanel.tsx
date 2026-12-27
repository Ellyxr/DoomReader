import { Cloud, CloudAlert, CloudCheck, HardDrive, MoreHorizontal, RefreshCw, Unplug } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { StorageInfo } from '@/lib/db'
import { backUpNow, connect, disconnect, useCloud, type CloudStatus } from '@/lib/drive/cloud'

const LABEL: Record<CloudStatus['phase'], string> = {
  saved: 'Backed up',
  waiting: 'Changes waiting',
  syncing: 'Backing up…',
  offline: 'Not backed up: offline',
  signin: 'Not backed up: sign in',
  error: 'Not backed up',
}
export const cloudLabel = (s: CloudStatus) => LABEL[s.phase]

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

function bytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

const ROW = 'flex min-h-14 items-center gap-3 px-3 py-2'

/** Google Drive's state and its one next step; the rest is in its menu. */
function DriveRow() {
  const s = useCloud()
  const bad = s.phase === 'signin' || s.phase === 'error'
  const Icon = !s.connected ? Cloud : bad ? CloudAlert : s.phase === 'saved' ? CloudCheck : Cloud
  const about = !s.connected
    ? 'Get your books back if this browser is cleared'
    : s.detail || (s.lastSync ? `Last backup ${when(s.lastSync)}` : 'No backup yet')
  return (
    <div className={ROW} role="status">
      <Icon className={`size-5 shrink-0 ${bad ? 'text-destructive' : s.connected ? 'text-primary' : ''}`} />
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-bold text-foreground">{s.connected ? cloudLabel(s) : 'Google Drive backup'}</div>
        <div>{about}</div>
        {s.connected && s.noOriginal > 0 && (
          <div>
            {s.noOriginal === 1 ? '1 book has' : `${s.noOriginal} books have`} no original file. Add{' '}
            {s.noOriginal === 1 ? 'it' : 'them'} again to save {s.noOriginal === 1 ? 'it' : 'them'}.
          </div>
        )}
      </div>
      {(!s.connected || s.phase === 'signin') && (
        <Button size="sm" className="rounded-full font-bold" onClick={connect}>
          {s.connected ? 'Sign in' : 'Connect'}
        </Button>
      )}
      {s.connected && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Google Drive options"
            className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full hover:bg-accent"
          >
            <MoreHorizontal className="size-[18px]" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-xl shadow-pop">
            {s.email && <div className="px-2 py-1.5 text-[13px] text-muted-foreground">{s.email}</div>}
            {s.phase !== 'signin' && (
              <DropdownMenuItem onSelect={backUpNow} disabled={s.phase === 'syncing'}>
                <RefreshCw />
                Back up now
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                void disconnect()
                  .catch(() => {})
                  .then(() => toast('Google Drive disconnected', { description: 'Books already there stay there.' }))
              }
            >
              <Unplug />
              Disconnect
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/**
 * Where the library is kept, at the foot of the Library tab. Downloading and restoring a backup file are in the ⋯ menu
 * at the top of the page (pages/Library).
 */
export function StoragePanel({ info, onPersist }: { info: StorageInfo | null; onPersist: () => void }) {
  return (
    <section aria-label="Storage and backup" className="px-safe py-6 text-[13px] leading-[18px] text-muted-foreground">
      <div className="divide-y rounded-2xl border">
        <DriveRow />
        {info?.supported && (
          <div className={ROW}>
            <HardDrive className="size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-bold text-foreground">This device</div>
              <div>
                {bytes(info.usage)} used{info.persisted ? ' · Protected' : ' · May be cleared if space runs low'}
              </div>
            </div>
            {!info.persisted && (
              <Button size="sm" variant="outline" className="rounded-full font-bold" onClick={onPersist}>
                Protect
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
