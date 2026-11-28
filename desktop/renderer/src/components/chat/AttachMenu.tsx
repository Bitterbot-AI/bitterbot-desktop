import { Image, Plus } from "lucide-react";
import { useRef } from "react";
import { IMAGE_ACCEPT } from "../../lib/image-prepare";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

/**
 * The composer's "+" menu. It lists only what works today, which is adding
 * images; other rows join as their flows ship.
 */
export function AttachMenu({ onFiles }: { onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        data-testid="attach-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Clear it so picking the same file again still fires a change.
          e.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Add to message"
            title="Add to message"
            className="grid size-9 shrink-0 place-items-center rounded-full text-ink-secondary transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover"
          >
            <Plus className="size-[18px]" strokeWidth={1.75} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="min-w-[200px]">
          <DropdownMenuItem onSelect={() => inputRef.current?.click()}>
            <Image className="size-[18px]" strokeWidth={1.75} />
            Add image…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
