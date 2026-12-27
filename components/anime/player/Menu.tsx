"use client";

import { bubble } from "@/components/motion";
import { Segments } from "@/components/Segments";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { dropdownItem, dropdownItemDefault, dropdownItemSelected, focusRing, popoverSurface } from "@/lib/ui";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";

/** Popover on wide screens, bottom sheet on phones. Height follows its page. */
export function MenuPanel({ page, back, label, children, onClose }: { page: string; back: boolean; label: string; children: ReactNode; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const content = pageRef.current;
    if (!box || !content) return;
    const fit = () => { box.style.height = `${content.offsetHeight + 2}px`; };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(content);
    return () => observer.disconnect();
  }, [page]);

  useLayoutEffect(() => bubble(boxRef.current), []);

  return (
    <>
      <div aria-hidden onClick={onClose} className="fixed inset-0 z-40 bg-black/50 animate-sheet-fade-in sm:absolute sm:bg-transparent" />
      <div
        ref={boxRef}
        role="dialog"
        aria-label={label}
        className={`player-menu ${popoverSurface} fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-50 overflow-y-auto overflow-x-hidden sm:absolute sm:inset-x-auto sm:bottom-20 sm:right-4 sm:w-80`}
      >
        <div key={page} ref={pageRef} className={`p-1.5 ${back ? "menu-back" : "menu-forward"}`}>{children}</div>
      </div>
    </>
  );
}

export function MenuHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  if (!onBack) return <p className="px-3 pb-2 pt-2.5 text-sm font-bold text-white">{title}</p>;
  return (
    <button type="button" onClick={onBack} className={`${dropdownItem} mb-1 font-bold text-white hover:bg-white/[0.07]`}>
      <ChevronLeftIcon className="h-4 w-4 text-zinc-400" />
      {title}
    </button>
  );
}

export function MenuRow({ icon, label, value, onClick }: { icon: ReactNode; label: string; value?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${dropdownItem} ${dropdownItemDefault}`}>
      <span className="text-zinc-400">{icon}</span>
      <span className="flex-1">{label}</span>
      {value && <span className="max-w-32 truncate text-xs text-zinc-500">{value}</span>}
      <ChevronRightIcon className="h-3.5 w-3.5 text-zinc-600" />
    </button>
  );
}

export function MenuOption({ selected, onClick, children, hint, badge }: { selected: boolean; onClick: () => void; children: ReactNode; hint?: ReactNode; badge?: ReactNode }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={selected} onClick={onClick} className={`${dropdownItem} ${selected ? dropdownItemSelected : dropdownItemDefault}`}>
      {badge}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
      {selected && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-red-400" />}
    </button>
  );
}

export function MenuToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`${dropdownItem} ${dropdownItemDefault} justify-between`}>
      {label}
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${checked ? "bg-red-500" : "bg-zinc-700"}`}>
        <span className="absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-[420ms] ease-(--spring-bouncy)" style={{ transform: `translateX(${checked ? 1.125 : 0.125}rem)` }} />
      </span>
    </button>
  );
}

/** Small segmented choice used by the subtitle style page. */
export function MenuChoice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="px-3 py-2">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">{label}</p>
      <Segments className="flex rounded-full border border-white/10 bg-zinc-900/60 p-1">
        {options.map((option) => (
          <button
            key={String(option.value)} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}
            className={`flex-1 rounded-full px-2 py-1 text-xs font-semibold transition duration-200 active:scale-[0.97] ${focusRing} ${
              option.value === value ? "" : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
            }`}
          >
            {option.label}
          </button>
        ))}
      </Segments>
    </div>
  );
}
