import { FileText, FolderPlus, Plus } from 'lucide-react'

import { useImporter } from '@/components/Importer'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const BOTTOM = 'calc(20px + env(safe-area-inset-bottom, 0px))'
const EDGE = 'calc(max(16px, (100vw - var(--page)) / 2 + 16px) + env(safe-area-inset-right, 0px))'

const ITEM = 'gap-3 rounded-lg px-3 py-2.5 text-[15px]'

/**
 * Floating "add books" button, pinned to the right edge of the 600px column. It asks whether to add books or a whole
 * folder, which is also where the reader learns that many can be picked at once. Scanning a sync code and adding link
 * shortcuts live in the Aa menu on Home and Library; the shortcuts themselves float on the left there (Shortcuts).
 */
export function Fab() {
  const { pick, pickFolder } = useImporter()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Add books"
        title="Add books"
        className="group fixed z-25 grid size-14 place-items-center rounded-full bg-primary text-white shadow-[0_2px_14px_color-mix(in_srgb,var(--primary)_35%,transparent)] hover:brightness-95"
        style={{ bottom: BOTTOM, right: EDGE }}
      >
        <Plus
          className="size-[26px] transition-transform duration-200 group-data-[state=open]:rotate-45 motion-reduce:transition-none"
          strokeWidth={2.2}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" sideOffset={10} className="min-w-[230px] rounded-2xl shadow-pop">
        <DropdownMenuItem className={ITEM} onSelect={pick}>
          <FileText className="size-5" />
          <span className="grid">
            <span className="font-bold">Add books</span>
            <span className="text-[13px] leading-4 text-muted-foreground">Pick one, or many at once</span>
          </span>
        </DropdownMenuItem>
        {pickFolder && (
          <DropdownMenuItem className={ITEM} onSelect={pickFolder}>
            <FolderPlus className="size-5" />
            <span className="grid">
              <span className="font-bold">Add a folder</span>
              <span className="text-[13px] leading-4 text-muted-foreground">Every book inside it</span>
            </span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
