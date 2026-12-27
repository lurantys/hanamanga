"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

let pending: string | null = null;
const listeners = new Set<() => void>();

/** Set by NavigationLoader from the click until the new page is in place. */
export function setPendingPath(path: string | null) {
  if (pending === path) return;
  pending = path;
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** Where the visitor is heading, or already is. Lets the header move with the click. */
export function useTargetPath(): string {
  const pathname = usePathname();
  return useSyncExternalStore(subscribe, () => pending, () => null) ?? pathname;
}
