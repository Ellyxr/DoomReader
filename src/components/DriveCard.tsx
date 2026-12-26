import { Cloud, CloudAlert, CloudCheck, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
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

/** Turning on the Google Drive backup, and how it is doing. */
export function DriveCard() {
  const s = useCloud()
  if (!s.connected)
    return (
      <div className="rounded-2xl border p-3">
        <p className="mb-2 text-foreground">
          Back up to Google Drive by itself. If this browser's data is cleared or you change devices, sign in again and
          your books, notes and place come back. DoomReader can only see the files it puts there.
        </p>
        <Button size="sm" className="rounded-full font-bold" onClick={connect}>
          <Cloud />
          Connect Google Drive
        </Button>
      </div>
    )

  const bad = s.phase === 'signin' || s.phase === 'error'
  const Icon = bad ? CloudAlert : s.phase === 'saved' ? CloudCheck : Cloud
  return (
    <div className="rounded-2xl border p-3" role="status">
      <div className="mb-2 flex items-start gap-2">
        <Icon className={`mt-0.5 size-4 shrink-0 ${bad ? 'text-destructive' : 'text-primary'}`} />
        <div className="min-w-0">
          <p className="font-bold text-foreground">{cloudLabel(s)}</p>
          {s.detail && <p>{s.detail}</p>}
          <p className="truncate">
            {s.lastSync ? `Last backup ${when(s.lastSync)}` : 'No backup yet'}
            {s.email && ` · ${s.email}`}
          </p>
          {s.noOriginal > 0 && (
            <p>
              {s.noOriginal === 1 ? '1 book has' : `${s.noOriginal} books have`} no original EPUB or PDF saved. Add the
              {s.noOriginal === 1 ? ' file' : ' files'} again to include {s.noOriginal === 1 ? 'it' : 'them'}.
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {s.phase === 'signin' ? (
          <Button size="sm" className="rounded-full font-bold" onClick={connect}>
            Sign in
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="rounded-full font-bold"
            onClick={backUpNow}
            disabled={s.phase === 'syncing'}
          >
            <RefreshCw />
            Back up now
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full font-bold"
          onClick={() =>
            void disconnect()
              .catch(() => {})
              .then(() => toast('Google Drive disconnected', { description: 'The books already there stay there.' }))
          }
        >
          Disconnect
        </Button>
      </div>
    </div>
  )
}
