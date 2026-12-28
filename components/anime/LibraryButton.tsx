"use client";

import { bubble } from "@/components/motion";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addToLibrary, getWatchStatus, isFinished, isInLibrary, removeFromLibrary, setFinished, subscribe } from "@/lib/anime/storage";
import type { Anime } from "@/lib/anime/types";
import { ctaAccent, ctaSecondary, dropdownItem, dropdownItemDefault, dropdownItemSelected, popoverSurface } from "@/lib/ui";
import { CheckIcon, ChevronDownIcon, LibraryIcon } from "@/components/icons";

export function LibraryButton({ anime }: { anime: Anime }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const saved = useSyncExternalStore(subscribe, () => isInLibrary(anime.key), () => false);
  const finished = useSyncExternalStore(subscribe, () => isFinished(anime.key), () => false);
  const watching = useSyncExternalStore(subscribe, () => getWatchStatus(anime.key) === "watching", () => false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const label = finished ? "Finished" : !saved ? "Add to List" : watching ? "Watching" : "Want to Watch";
  const run = (action: () => void) => () => { action(); setOpen(false); };
  const toWatch = saved && !finished;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`List status for ${anime.title}: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={saved || finished ? ctaAccent : ctaSecondary}
      >
        {finished ? <CheckIcon /> : <LibraryIcon />}
        <span key={label} className="collection-reveal">{label}</span>
        <ChevronDownIcon className={`h-3.5 w-3.5 opacity-70 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div ref={bubble} role="menu" aria-label={`${anime.title} list status`} className={`${popoverSurface} absolute left-0 top-full z-50 mt-2 w-56 overflow-hidden p-1.5 text-left`}>
          <button
            type="button" role="menuitem"
            onClick={run(() => { addToLibrary(anime); if (finished) setFinished(anime.key, false); })}
            className={`${dropdownItem} justify-between ${toWatch ? dropdownItemSelected : dropdownItemDefault}`}
          >
            {watching ? "Watching" : "Want to Watch"}
            {toWatch && <CheckIcon className="h-3.5 w-3.5 text-red-400" />}
          </button>
          <button
            type="button" role="menuitem"
            onClick={run(() => { addToLibrary(anime); setFinished(anime.key, true); })}
            className={`${dropdownItem} justify-between ${finished ? dropdownItemSelected : dropdownItemDefault}`}
          >
            Mark as Finished
            {finished && <CheckIcon className="h-3.5 w-3.5 text-red-400" />}
          </button>
          {(saved || finished) && (
            <>
              <div role="separator" className="my-1 h-px bg-white/10" />
              <button
                type="button" role="menuitem"
                onClick={run(() => { removeFromLibrary(anime.key); if (finished) setFinished(anime.key, false); })}
                className={`${dropdownItem} text-red-300 hover:bg-red-500/10 hover:text-red-200`}
              >
                Remove from list
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
